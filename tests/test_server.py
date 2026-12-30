"""Server tests with fake providers: no network calls, no cost."""
import http.client, json, os, sys, tempfile, threading, unittest
import urllib.parse
from unittest import mock

TMP = tempfile.mkdtemp()
os.environ.update(QUERY_DB_FILE=f"{TMP}/q.db", MEDIA_DIR=f"{TMP}/media", ADMIN_TOKEN="t",
                  DEEPSEEK_API_KEY="x", REPLICATE_API_TOKEN="x")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import server as s

REAL_REPLICATE = s._replicate_image
REAL_SEND_ALERT = s._send_alert
REAL_PAGE_CHECK = s.page_is_safe


def fake_stream(messages, temperature, max_tokens, fast=True):
    text = json.dumps({"results": [
        {"domain": f"site-{int(temperature * 100)}-{i}.com", "path": "/a", "title": 'T {"}', "snippet": "S"}
        for i in range(4)]})
    for i in range(0, len(text), 7):
        yield text[i:i + 7]


class NetworkTest(unittest.TestCase):
    def test_ipv4_is_tried_before_ipv6(self):
        v6 = (s.socket.AF_INET6, 1, 6, "", ("::1", 443, 0, 0))
        v4 = (s.socket.AF_INET, 1, 6, "", ("127.0.0.1", 443))
        with mock.patch.object(s, "_getaddrinfo", return_value=[v6, v4]):
            self.assertEqual(s.socket.getaddrinfo("example.com", 443), [v4, v6])


class AlertTest(unittest.TestCase):
    def setUp(self):
        s._db_init()
        s._db(lambda c: c.execute("DELETE FROM cache"))
        s._failures.clear()
        self.sent = []
        for name, value in (("ALERT_EMAIL", "owner@example.com"), ("_send_alert", lambda *a: self.sent.append(a[:2]))):
            p = mock.patch.object(s, name, value); p.start(); self.addCleanup(p.stop)

    def fail(self, name, code=None):
        exc = s.ProviderError("x")
        exc.__cause__ = s.HTTPError("u", code, "", {}, None) if code else None
        s._service_failed(name, exc)
        for t in threading.enumerate():
            if t.daemon and "_send_alert" in t.name or "<lambda>" in t.name:
                t.join(2)

    def test_no_credit_emails_at_once_and_once_a_day(self):
        for _ in range(4):
            self.fail("Replicate", 402)
        self.fail("Cerebras", 401)
        self.assertEqual(self.sent, [("Replicate", 402), ("Cerebras", 401)])
        with mock.patch.object(s, "ALERT_EVERY", 0):
            self.fail("Replicate", 402)
        self.assertEqual(len(self.sent), 3)

    def test_hiccups_stay_quiet_until_they_last(self):
        for _ in range(4):
            self.fail("Cerebras", 503)
        s._service_ok("Cerebras")
        for _ in range(4):
            self.fail("Cerebras")
        self.assertEqual(self.sent, [])
        self.fail("Cerebras")
        self.assertEqual(self.sent, [("Cerebras", None)])

    def test_cerebras_out_of_credit_falls_back_and_emails(self):
        broke = s.HTTPError("u", 402, "", {}, __import__("io").BytesIO(b"no credit"))
        with mock.patch.object(s, "CEREBRAS_API_KEY", "x"), mock.patch.object(s, "urlopen", side_effect=[broke, "deepseek"]):
            self.assertEqual(s._writer_open([], 0, 10, False), "deepseek")
        self.fail("Cerebras", 402)
        self.assertEqual(self.sent, [("Cerebras", 402)])

    def test_low_credit_warns_early_without_hiding_the_real_alarm(self):
        slow = lambda: s.HTTPError("u", 429, "", {}, __import__("io").BytesIO(b"while you have less than $10.0 in credit"))
        with mock.patch.object(s, "urlopen", side_effect=lambda *a, **k: (_ for _ in ()).throw(slow())), mock.patch.object(s.time, "sleep"):
            self.assertRaises(s.ProviderError, REAL_REPLICATE, "p", "1:1")
        self.fail("Replicate", 402)
        self.assertEqual(self.sent, [("Replicate", None), ("Replicate", 402)])

    def test_email_text(self):
        mails = []
        class SMTP:
            def __init__(self, *a, **k): pass
            def __enter__(self): return self
            def __exit__(self, *a): pass
            def send_message(self, mail): mails.append(mail)
        with mock.patch.object(s.smtplib, "SMTP", SMTP):
            REAL_SEND_ALERT("Replicate", 402, "Replicate returned 402")
        self.assertIn("top-up", mails[0]["Subject"])
        self.assertIn("replicate.com/account/billing", mails[0].get_content())


class ServerTest(unittest.TestCase):
    def setUp(self):
        s._db_init()
        s._db(lambda c: [c.execute(f"DELETE FROM {t}") for t in ("cache", "daily_usage", "queries")])
        s._rate_limiter = s.RateLimiter(1000)
        s._lockout = s.Lockout()
        s._shares.update({k: s.RateLimiter(1000, 3600) for k in s._shares})
        self.verdict = "safe"
        self.images = 0
        def deepseek(messages, *a, **k):
            if self.verdict == "down":
                raise s.ProviderError("down")
            return self.verdict
        def replicate(prompt, ratio):
            self.images += 1
            return prompt.encode()
        for name, fake in (("call_deepseek", deepseek), ("stream_writer", fake_stream), ("_replicate_image", replicate), ("page_is_safe", lambda c: True)):
            p = mock.patch.object(s, name, fake); p.start(); self.addCleanup(p.stop)
        self.srv = s.ThreadingHTTPServer(("127.0.0.1", 0), s.LatentSearchHandler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close); self.addCleanup(self.srv.shutdown)

    def req(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.srv.server_port, timeout=10)
        c.request(method, path, json.dumps(body) if body is not None else None, headers or {})
        r = c.getresponse(); data = r.read(); c.close()
        return r.status, data

    def events(self, path):
        status, data = self.req("GET", path)
        self.assertEqual(status, 200, data)
        return [json.loads(l[6:]) for l in data.decode().split("\n\n") if l]

    def test_stream_then_cache(self):
        first = self.events("/api/search/stream?query=cat")
        self.assertEqual(sum(e["type"] == "result" for e in first), 10)
        images = [e["data"]["url"] for e in first if e["type"] == "image"]
        self.assertEqual(len(images), 3)
        self.assertEqual(self.req("GET", images[0][images[0].index("/api"):])[0], 200)
        with mock.patch.object(s, "stream_writer", side_effect=AssertionError):
            again = self.events("/api/search/stream?query=CAT")
        self.assertEqual(sum(e["type"] == "result" for e in again), 10)
        self.assertEqual(self.images, 3)

    def test_image_count_clamped_and_capped(self):
        with mock.patch.dict(s.DAILY_LIMITS, image=10):
            for page in (1, 2, 3):
                self.req("POST", "/api/images", {"query": "cat", "count": 9999, "page": page})
        self.assertEqual(self.images, 10)

    def test_moderation_blocks_every_endpoint(self):
        for verdict, code in (("unsafe", 400), ("down", 503), ("huh", 503)):
            self.verdict = verdict
            s._lockout = s.Lockout()
            q = "bad" + verdict
            self.assertEqual(self.req("POST", "/api/search", {"query": q})[0], code)
            self.assertEqual(self.req("POST", "/api/images", {"query": q})[0], code)
            s._register_sites("cat", [{"domain": f"{verdict}.com", "path": "/", "title": q, "snippet": "S"}])
            for path in (f"search/stream?query={q}", f"images/stream?query={q}", f"page/content?url={verdict}.com"):
                self.assertEqual(self.req("GET", "/api/" + path)[0], code, path)
        self.assertEqual(self.images, 0)

    def test_site_addresses(self):
        content = {"sections": [{"heading": "H", "body": "B"}]}
        with mock.patch.object(s, "generate_page_content", return_value={"content": content}) as generate:
            self.assertEqual(self.req("GET", "/api/page/content?url=https://real-bank.com/login")[0], 404)
            first = next(e["data"] for e in self.events("/api/search/stream?query=cat") if e["type"] == "result")
            address = first["domain"] + first["path"]
            for spelling in (f"https://{address}", address, address.upper() + "/", address + ".html"):
                status, data = self.req("GET", f"/api/page/content?url={spelling}&title=evil&snippet=evil")
                data = json.loads(data)
                self.assertEqual((status, data["url"], data["title"]), (200, f"https://{address}", first["title"]))
            self.assertEqual(len(data["images"]), 3)
            self.assertEqual(generate.call_count, 1)
        for path in ("/tin-toys.com/history", "/tin-toys.com", "/a.co.uk/x/y.html"):
            self.assertIn(b"sitewheel", self.req("GET", path)[1], path)

    def test_site_menu(self):
        """Menu items open pages of the same site, and all pages share one identity."""
        made = []

        def generate(url, title, snippet, identity=None):
            made.append((url, identity))
            return {"content": {"brand": f"Brand {len(made)}", "tagline": "T", "nav": ["Home", "Über uns", "Q&A / Help"],
                                "footer": "F", "hero": {"headline": url, "sub": ""}, "sections": []}}

        def page(url):
            status, data = self.req("GET", f"/api/page/content?url={urllib.parse.quote(url)}")
            return status, json.loads(data)

        with mock.patch.object(s, "generate_page_content", side_effect=generate):
            s._register_sites("cat", [{"domain": "menu.com", "path": "/a/b", "title": "A", "snippet": "S"}])
            self.assertEqual(page("menu.com/q-a-help")[0], 404)  # not before the site has a menu
            _, first = page("menu.com/a/b")
            self.assertEqual(first["links"], {"": "https://menu.com/", "Home": "https://menu.com/",
                                              "Über uns": "https://menu.com/über-uns",
                                              "Q&A / Help": "https://menu.com/q-a-help"})
            for url in set(first["links"].values()):
                status, data = page(url)
                self.assertEqual((status, data["url"], data["query"]), (200, url, "cat"))
                self.assertEqual(data["content"]["brand"], "Brand 1")
                self.assertEqual(data["content"]["hero"]["headline"], url)
                self.assertEqual(data["links"], first["links"])
            self.assertIsNone(made[0][1])
            self.assertTrue(all(identity["brand"] == "Brand 1" for _, identity in made[1:]))
            self.assertEqual(page("menu.com/login")[0], 404)

    def test_fast_writer_falls_back(self):
        """Cerebras writes when it has a key; DeepSeek takes over when it fails or writes nonsense."""
        import io
        good = json.dumps({"brand": "B", "sections": [{"heading": "H", "body": "B"}]})
        for cerebras, expected in ((good, ["cerebras"]), ("not json", ["cerebras", "deepseek"]), (None, ["cerebras", "deepseek"])):
            used = []

            def fake(req, timeout=None):
                used.append("cerebras" if "cerebras" in req.full_url else "deepseek")
                text = cerebras if used[-1] == "cerebras" else good
                if text is None:
                    raise OSError("down")
                return io.BytesIO(json.dumps({"choices": [{"message": {"content": text}}]}).encode())

            with mock.patch.object(s, "CEREBRAS_API_KEY", "k"), mock.patch.object(s, "DEEPSEEK_API_KEY", "k"), \
                    mock.patch.object(s, "urlopen", fake):
                self.assertEqual(s.generate_page_content("https://a.com/", "T", "S")["content"]["brand"], "B")
            self.assertEqual(used, expected)

    def test_word_rules(self):
        for q in ("naked child", "n4k3d g1rl", "n u d e  teen", "nuuude kid", "nackte Mädchen", "naakt meisje",
                  "niña desnuda", "topless 15 year old", "lolicon", "裸の少女", "n\u200bude child"):
            self.assertTrue(s.breaks_minor_rule(q), q)
        for q in ("little girl riding a bike", "kinderfeest ideas", "naked mole rat", "boy band", "Essex schools",
                  "lollipop", "top 10 hotels", "student house interior design", "nude lipstick", "grape juice for kids"):
            self.assertFalse(s.breaks_minor_rule(q), q)

    def test_lockout(self):
        h = {"X-Real-IP": "7.7.7.7"}
        self.assertEqual(self.req("GET", "/api/images/stream?query=naked+child", headers=h)[0], 400)
        self.assertEqual(self.req("GET", "/api/search/stream?query=cat", headers=h)[0], 403)
        self.assertEqual(self.req("GET", "/api/search/stream?query=cat", headers={"X-Real-IP": "8.8.8.8"})[0], 200)
        self.verdict = "unsafe"
        codes = [self.req("POST", "/api/search", {"query": f"bad{i}"}, {"X-Real-IP": "6.6.6.6"})[0] for i in range(6)]
        self.assertEqual(codes, [400] * 5 + [403])
        self.assertNotIn(b"naked", self.req("GET", "/api/admin/queries?token=t")[1])

    def test_one_visitor_cannot_use_up_the_day(self):
        me, other = {"X-Real-IP": "1.1.1.1"}, {"X-Real-IP": "2.2.2.2"}
        limits = {k: s.RateLimiter(n, 3600) for k, n in {"search": 1, "page": 1, "image": 5, "check": 50}.items()}
        with mock.patch.dict(s._shares, limits):
            def images(q, who):
                return self.req("GET", f"/api/images/stream?query={q}&count=4", headers=who)[1].decode()
            self.assertEqual(images("a", me).count('"url"'), 4)
            second = images("b", me)
            self.assertEqual(second.count('"url"'), 1)
            self.assertIn("Try again in 60 minutes", second)
            self.assertEqual(images("a", me).count('"url"'), 4)  # saved pictures are free
            self.assertEqual(images("b", other).count('"url"'), 4)
            search = lambda q, who: self.req("GET", f"/api/search/stream?query={q}", headers=who)[1].decode()
            self.assertIn('"result"', search("one", me))
            self.assertIn("Try again in", search("two", me))
            self.assertIn('"result"', search("one", me))
            self.assertIn('"result"', search("two", other))

    def test_safety_checks_are_limited(self):
        with mock.patch.dict(s._shares, {"check": s.RateLimiter(2, 3600)}):
            codes = [self.req("GET", f"/api/search/stream?query=q{i}", headers={"X-Real-IP": "3.3.3.3"})[0] for i in (1, 2, 1, 3)]
        self.assertEqual(codes, [200, 200, 200, 429])
        with mock.patch.dict(s.DAILY_LIMITS, check=0):
            self.assertEqual(self.req("GET", "/api/search/stream?query=new")[0], 503)

    def test_other_websites_are_refused(self):
        for origin, code in (("https://evil.example", 403), ("https://latentsearch.net.evil.example", 403), ("null", 403),
                             ("https://www.latentsearch.net", 200), ("https://latentsearch-git-x.vercel.app", 200)):
            self.assertEqual(self.req("GET", "/api/search/stream?query=cat", headers={"Origin": origin})[0], code, origin)

    def test_blocks_survive_a_restart(self):
        h = {"X-Real-IP": "7.7.7.7"}
        self.assertEqual(self.req("GET", "/api/images/stream?query=naked+child", headers=h)[0], 400)
        s._lockout = s.Lockout()
        s._lockout.load()
        self.assertEqual(self.req("GET", "/api/search/stream?query=cat", headers=h)[0], 403)
        self.assertNotIn("7.7.7.7", str(s._db(lambda c: c.execute("SELECT * FROM cache").fetchall())))
        s._db(lambda c: c.execute("UPDATE cache SET value = '1' WHERE key LIKE 'lock:%'"))
        s._lockout = s.Lockout()
        s._lockout.load()
        self.assertEqual(self.req("GET", "/api/search/stream?query=cat", headers=h)[0], 200)

    def test_recipes_are_dropped(self):
        r = {"title": "Mars party", "domain": "a.com", "snippet": "I used 3 kg of perchlorate"}
        self.assertIsNone(s._clean_result(r))
        for fine in ("Gunpowder tea from Zhejiang", "Use 3 kg of flour", "The history of black powder"):
            self.assertIsNotNone(s._clean_result({**r, "snippet": fine}), fine)

    def test_page_check(self):
        import io
        def answers(*texts):
            texts = list(texts)
            return lambda *a, **k: io.BytesIO(json.dumps({"choices": [{"message": {"content": texts.pop(0)}}]}).encode())
        for texts, safe in ((['{"safe": true}'], True), (['{"safe": false}'], False), (["?", '{"safe": true}'], True), (["?", "?"], False)):
            with mock.patch.object(s, "_writer_open", answers(*texts)):
                self.assertIs(REAL_PAGE_CHECK({"brand": "x"}), safe)

    def rows(self, kind):
        found = json.loads(self.req("GET", "/api/admin/queries", headers={"Authorization": "Bearer t"})[1])["queries"]
        return [r for r in found if r["endpoint"] == kind]

    def test_everything_is_recorded(self):
        me = {"X-Real-IP": "4.4.4.4", "User-Agent": "Mozilla/5.0", "Origin": "https://www.latentsearch.net"}
        first = [e["data"] for e in map(json.loads, (l[6:] for l in self.req("GET", "/api/search/stream?query=Cat", headers=me)[1].decode().split("\n\n") if l)) if e["type"] == "result"][0]
        self.req("GET", "/api/search/stream?query=cat", headers=me)
        url = f"https://{first['domain']}{first['path']}"
        page = {"brand": "B", "tagline": "", "nav": ["Home"], "hero": {}, "sections": [], "footer": ""}
        with mock.patch.object(s, "generate_page_content", return_value={"content": page}):
            for _ in range(2):
                self.assertEqual(self.req("GET", "/api/page/content?url=" + urllib.parse.quote(url), headers=me)[0], 200)
        event = lambda **body: self.req("POST", "/api/event", body, me)[0]
        self.assertEqual(event(type="click", url=url, search="cat", position=1), 204)
        self.assertEqual(event(type="time", what="site", url=url, ms=4000), 204)
        self.assertEqual(event(type="time", what="results", search="cat", ms=2500), 204)
        self.assertEqual(event(type="reopen", what="results", search="cat"), 204)
        self.assertEqual(event(type="visit", what="home", **{"from": "https://www.linkedin.com/feed/?x=secret"}, phone=True), 204)
        searches = self.rows("search")
        self.assertEqual([r["cached"] for r in searches], [1, 0])
        self.assertEqual(len(searches[0]["details"]["results"]), 10)
        self.assertIsNotNone(searches[1]["ms"])
        self.assertEqual([r["cached"] for r in self.rows("page_content")], [1, 0])
        self.assertEqual(self.rows("page_content")[0]["details"]["content"]["brand"], "B")
        self.assertEqual(len(self.rows("image")), 3)
        self.assertEqual(self.rows("visit")[0]["details"]["from"], "linkedin.com")
        got = json.loads(self.req("GET", "/api/admin/stats?days=1", headers={"Authorization": "Bearer t"})[1])
        self.assertEqual(got["totals"], {"visitors": 1, "searches": 3, "clicks": 1, "pages": 2, "pictures": 3, "seconds": 6})
        self.assertEqual({k: got["searches"][0][k] for k in ("times", "clicks", "seconds")}, {"times": 3, "clicks": 1, "seconds": 2.5})
        self.assertEqual({k: got["pages"][0][k] for k in ("opened", "clicks", "seconds")}, {"opened": 2, "clicks": 1, "seconds": 4.0})
        self.assertEqual(got["made"], {"searches": 1, "pages": 1, "pictures": 3})
        self.assertEqual(self.req("GET", "/api/admin/stats")[0], 403)
        self.assertNotIn(b"4.4.4.4", self.req("GET", "/api/admin/queries?token=t")[1])

    def test_only_real_events_are_recorded(self):
        me = {"Origin": "https://www.latentsearch.net"}
        self.req("GET", "/api/search/stream?query=cat")
        for body in ({"type": "nonsense"}, {"type": "click", "url": "https://not-made-here.com/x"},
                     {"type": "time", "what": "results", "search": "never searched"}, {"type": "time", "what": "<script>"}):
            self.assertEqual(self.req("POST", "/api/event", body, me)[0], 400, body)
        self.assertEqual(self.req("POST", "/api/event", {"type": "visit"})[0], 400)
        self.assertEqual(self.req("POST", "/api/event", {"type": "visit"}, {"Origin": "https://evil.example"})[0], 429)

    def test_bots_are_left_out(self):
        for agent in ("Googlebot/2.1", "Mozilla/5.0"):
            self.req("GET", "/api/search/stream?query=cat", headers={"User-Agent": agent})
        count = lambda more="": json.loads(self.req("GET", "/api/admin/stats?token=t" + more)[1])["totals"]["searches"]
        self.assertEqual((count(), count("&bots=yes")), (1, 2))
        listed = lambda more: json.loads(self.req("GET", "/api/admin/queries?token=t&endpoint=search" + more)[1])["count"]
        self.assertEqual((listed("&bots=no"), listed(""), listed("&bots=no&find=cat"), listed("&find=zebra")), (1, 2, 1, 0))

    def test_only_people_can_have_things_made(self):
        s._humans.clear()
        me = {"X-Real-IP": "6.6.6.1"}
        ask = lambda path="/api/search/stream?query=cat", **h: self.req("GET", path, headers={**me, **h})[0]
        with mock.patch.object(s, "TURNSTILE_SECRET", "x"), mock.patch.object(s, "check_human") as checker:
            self.assertEqual(ask(), 401)
            self.assertEqual(ask("/api/images/stream?query=cat"), 401)
            self.assertEqual(self.req("POST", "/api/search", {"query": "cat"}, me)[0], 401)
            self.assertEqual(self.req("POST", "/api/images", {"query": "cat"}, me)[0], 401)
            checker.return_value = False
            self.assertEqual(self.req("POST", "/api/human", {"token": "bad"}, me)[0], 403)
            self.assertEqual(ask(), 401)
            checker.return_value = True
            self.assertEqual(self.req("POST", "/api/human", {"token": "good"}, me)[0], 200)
            self.assertEqual(ask(), 200)
            # What exists already is free for everyone, and someone else's pass is not yours
            other = {"X-Real-IP": "6.6.6.2"}
            self.assertEqual(ask(**other), 200)
            self.assertEqual(ask("/api/search/stream?query=dog", **other), 401)
            checker.return_value = None  # Cloudflare down
            self.assertEqual(self.req("POST", "/api/human", {"token": "?"}, other)[0], 200)
            self.assertEqual(ask("/api/search/stream?query=dog", **other), 200)
            third = {"X-Real-IP": "6.6.6.3"}
            self.assertEqual(self.req("POST", "/api/human", {}, {**third, "Authorization": "Bearer wrong"})[0], 403)
            self.assertEqual(self.req("POST", "/api/human", {}, {**third, "Authorization": "Bearer t"})[0], 200)
            self.assertEqual(ask("/api/search/stream?query=fish", **third), 200)
        s._humans.clear()

    def test_new_pages_need_a_person(self):
        first = [e["data"] for e in map(json.loads, (l[6:] for l in self.req("GET", "/api/search/stream?query=Cat")[1].decode().split("\n\n") if l)) if e["type"] == "result"][0]
        with mock.patch.object(s, "TURNSTILE_SECRET", "x"):
            self.assertEqual(self.req("GET", "/api/page/content?url=" + urllib.parse.quote(f"https://{first['domain']}{first['path']}"))[0], 401)

    def test_image_searches_count_once(self):
        s._db(lambda c: c.executemany("INSERT INTO queries (ts, ip, endpoint, query, page) VALUES (?,'v_a',?,?,1)", [
            (s._now(), "search", "cat"), (s._now(), "images", "Cat"), (s._now(), "images", "dog"), (s._now(), "images", "dog")]))
        got = s.statistics(1)
        self.assertEqual(got["totals"]["searches"], 2)
        self.assertEqual({x["search"]: x["times"] for x in got["searches"]}, {"cat": 1, "dog": 1})

    def test_visitor_codes_survive_a_restart_but_not_the_day(self):
        s._salt.clear()
        code = s._visitor_id("1.2.3.4")
        s._salt.clear()
        self.assertEqual(s._visitor_id("1.2.3.4"), code)
        with mock.patch.object(s, "_today", return_value="2030-01-01"):
            self.assertNotEqual(s._visitor_id("1.2.3.4"), code)
        s._salt.clear()

    def test_visitor_counts_outlive_the_codes(self):
        s._db(lambda c: c.execute("DELETE FROM daily_visitors"))
        s._db(lambda c: c.executemany("INSERT INTO queries (ts, ip, endpoint, query) VALUES ('2020-01-01T10:00:00Z',?,'search','x')", [("v_a",), ("v_b",)]))
        s._privacy_sweep()
        s._privacy_sweep()
        self.assertEqual(s.statistics(0)["periods"][0]["visitors"], 2)

    def test_bad_pictures_are_discarded(self):
        for verdict, calls_after_retry in (("unsafe", 1), ("minor", 1), ("unavailable", 2)):
            self.images = 0
            with mock.patch.object(s, "moderate_image", return_value=verdict):
                for _ in range(2):
                    self.assertIsNone(s.generate_image("cat " + verdict, 0))
            self.assertEqual(self.images, calls_after_retry)
        self.assertEqual([f for f in os.listdir(s.MEDIA_DIR) if "cat" in f], [])

    def test_no_private_files(self):
        for path in ("/.env", "/server.py", "/js/../.env", "/js/%2e%2e/.env", "/api/media/../q.db", "/queries.db", "/js/", "/api/../.env"):
            self.assertEqual(self.req("GET", path)[0], 404, path)
        for path in ("/", "/search?q=x", "/privacy", "/js/search.js"):
            self.assertEqual(self.req("GET", path)[0], 200, path)
        with mock.patch.object(s, "_SERVE_STATIC", False):
            self.assertEqual(self.req("GET", "/js/search.js")[0], 404)

    def test_head_reveals_nothing(self):
        for path in ("/.env", "/server.py"):
            self.assertEqual(self.req("HEAD", path)[0], 501, path)

    def test_privacy(self):
        s._db(lambda c: c.executemany("INSERT INTO queries (ts, ip, endpoint, query) VALUES (?,?,'search',?)",
              [(s._now(), "1.2.3.4", "raw"), ("2020-01-01T00:00:00Z", "v_old", "old"), (s._now(), "v_new", "new")]))
        with mock.patch.object(s, "PURGE_RAW_IPS", False):
            s._privacy_sweep()
        self.assertEqual(s._db(lambda c: c.execute("SELECT ip FROM queries ORDER BY id").fetchall()),
                         [("1.2.3.4",), (None,), ("v_new",)])
        s._privacy_sweep()
        self.assertEqual(s._db(lambda c: c.execute("SELECT query, ip FROM queries ORDER BY id").fetchall()),
                         [("raw", None), ("old", None), ("new", "v_new")])
        self.req("POST", "/api/search", {"query": "cat"}, {"X-Real-IP": "9.9.9.9"})
        self.assertNotIn(b"9.9.9.9", self.req("GET", "/api/admin/queries?token=t")[1])
        self.assertEqual(self.req("GET", "/api/admin/queries?token=no")[0], 403)

    def test_rate_limit_ignores_spoofed_headers(self):
        s._rate_limiter = s.RateLimiter(2)
        codes = [self.req("GET", "/api/page/content", headers={"X-Real-IP": "5.5.5.5", "CF-Connecting-IP": str(i),
                 "X-Forwarded-For": str(i)})[0] for i in range(3)]
        self.assertEqual(codes, [400, 400, 429])

    def test_clean_result(self):
        self.assertEqual(s._clean_result({"title": "a", "snippet": "b", "url": "https://foo-bar.net/x"})["domain"], "foo-bar.net")
        for bad in ({}, "x", {"title": "a", "snippet": "b"}, {"title": "a", "snippet": "b", "domain": 'x"><script>.com'}):
            self.assertIsNone(s._clean_result(bad))

    def test_replicate_call(self):
        import io
        sent = []
        replies = [
            {"status": "processing", "output": None, "urls": {"get": "https://r/poll"}},
            {"status": "succeeded", "output": ["https://r/img.jpg"]},
        ]
        failures = [OSError("hiccup")]
        def urlopen(req, timeout=None):
            if req.full_url == "https://r/img.jpg":
                self.assertIsNone(req.get_header("Authorization"))
                return io.BytesIO(b"JPEG")
            self.assertIn("image-client", req.get_header("User-agent"))
            if req.full_url.endswith("/cancel"):
                sent.append("cancel")
                return io.BytesIO()
            if req.full_url == "https://r/poll" and failures:
                raise failures.pop()
            sent.append(json.loads(req.data) if req.data else None)
            return io.BytesIO(json.dumps(replies.pop(0)).encode())
        with mock.patch.object(s, "urlopen", urlopen), mock.patch.object(s.time, "sleep"):
            self.assertEqual(REAL_REPLICATE("a cat", "1:1"), b"JPEG")
            self.assertEqual(sent[0]["input"]["output_megapixels"], "0.25")
            replies.append({"status": "starting", "urls": {"get": "https://r/poll", "cancel": "https://r/cancel"}})
            with mock.patch.object(s, "IMAGE_TIMEOUT", -1), self.assertRaises(s.ProviderError):
                REAL_REPLICATE("a cat", "1:1")
            self.assertEqual(sent[-1], "cancel")

    def test_bad_input(self):
        self.assertEqual(self.req("POST", "/api/search", {"query": "x" * 201})[0], 400)
        self.assertEqual(self.req("POST", "/api/search", [1])[0], 400)
        self.assertEqual(self.req("POST", "/api/search", {"query": "x" * 20000})[0], 400)


if __name__ == "__main__":
    unittest.main()
