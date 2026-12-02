"""Contract unit tests using an isolated host stub."""
import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path

owner = "0x" + "1" * 40
reviewer = "0x" + "2" * 40

class Rejection(Exception):
    pass

gl = types.SimpleNamespace(
    Contract=object,
    message_raw={"datetime": "2026-12-02T00:00:00+00:00"},
    vm=types.SimpleNamespace(UserError=Rejection),
    message=types.SimpleNamespace(sender_address=owner),
    public=types.SimpleNamespace(write=lambda f:f, view=lambda f:f),
    eq_principle=types.SimpleNamespace(strict_eq=lambda f:f()),
    nondet=types.SimpleNamespace(web=types.SimpleNamespace()),
)
sdk = types.ModuleType("genlayer")
sdk.gl, sdk.u256, sdk.TreeMap, sdk.Address = gl, int, dict, str
prior = sys.modules.get("genlayer")
sys.modules["genlayer"] = sdk
spec = importlib.util.spec_from_file_location("docket_loom", Path(__file__).resolve().parents[1] / "contracts/docket_loom.py")
module = importlib.util.module_from_spec(spec)
try:
    spec.loader.exec_module(module)
finally:
    if prior is None:
        del sys.modules["genlayer"]
    else:
        sys.modules["genlayer"] = prior


class ProtocolTest(unittest.TestCase):
    def setUp(self):
        self.contract = module.DocketLoom()
        self.contract.records = {}
        gl.message_raw["datetime"] = "2026-12-02T00:00:00+00:00"
        gl.message.sender_address = owner
        gl.eq_principle.strict_eq = lambda fn: fn()
        self.digest = "a" * 64
        self.contract.create("2026-24372", reviewer, self.digest)
        self.source()

    def source(self, close="2027-01-15", status=200):
        def get(url):
            self.assertTrue(url.startswith(module.ROOT + "2026-24372.json?"))
            body = json.dumps({"document_number": "2026-24372", "publication_date": "2026-12-01",
                               "comments_close_on": close}).encode()
            return types.SimpleNamespace(status=status, body=body)
        gl.nondet.web.get = get

    def state(self):
        return json.loads(self.contract.dossier(1))

    def review(self):
        gl.message.sender_address = reviewer
        self.contract.inspect(1)
        with self.assertRaisesRegex(Rejection, "DRAFT_CHANGED"):
            self.contract.approve(1, "b" * 64)
        self.assertEqual(self.state()["state"], "READY")
        self.contract.approve(1, self.digest)
        gl.message.sender_address = owner

    def test_issue_and_replay(self):
        with self.assertRaisesRegex(Rejection, "REVIEWER_AND_PROPOSAL_REQUIRED"):
            self.contract.inspect(1)
        self.review()
        self.contract.issue(1)
        self.assertEqual(self.state()["state"], "ISSUED")
        with self.assertRaisesRegex(Rejection, "OWNER_AND_APPROVAL_REQUIRED"):
            self.contract.issue(1)
        self.assertEqual(self.state()["issued_day"], "2026-12-02")

    def test_changed_window_blocks_issue(self):
        self.review()
        self.source("2027-01-16")
        self.contract.issue(1)
        self.assertEqual((self.state()["state"], self.state()["reason"]), ("HELD", "WINDOW_CHANGED"))
        self.assertEqual(self.state()["closes"], "2027-01-15")

    def test_missing_dates_and_cutoff(self):
        gl.message.sender_address = reviewer
        self.source(None)
        self.contract.inspect(1)
        self.assertEqual((self.state()["state"], self.state()["reason"]), ("HELD", "MISSING_DATES"))
        self.setUp()
        gl.message.sender_address = reviewer
        gl.message_raw["datetime"] = "2027-01-15T00:00:00+00:00"
        self.contract.inspect(1)
        self.assertEqual(self.state()["reason"], "INTERNAL_CUTOFF_PASSED")

    def test_upstream_and_disagreement_leave_proposal(self):
        gl.message.sender_address = reviewer
        self.source(status=503)
        with self.assertRaisesRegex(Rejection, "REGISTER_UNAVAILABLE"):
            self.contract.inspect(1)
        self.assertEqual(self.state()["state"], "PROPOSED")
        self.source()

        def reject_disagreement(fn):
            leader = fn()
            self.source("2027-01-16")
            if fn() != leader:
                raise Rejection("TEST_NO_EQUIVALENCE")
            return leader

        gl.eq_principle.strict_eq = reject_disagreement
        with self.assertRaisesRegex(Rejection, "TEST_NO_EQUIVALENCE"):
            self.contract.inspect(1)
        self.assertEqual(self.state()["state"], "PROPOSED")
