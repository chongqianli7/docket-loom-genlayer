# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
import json
import re
from datetime import date, datetime
from genlayer import *

ROOT = "https://www.federalregister.gov/api/v1/documents/"


def fetch_window(number: str) -> str:
    query = "?fields%5B%5D=document_number&fields%5B%5D=publication_date&fields%5B%5D=comments_close_on"
    response = gl.nondet.web.get(ROOT + number + ".json" + query)
    if response.status == 404:
        return "NOT_FOUND"
    if response.status != 200 or response.body is None:
        raise gl.vm.UserError("REGISTER_UNAVAILABLE")
    document = json.loads(response.body)
    if document.get("document_number") != number:
        raise gl.vm.UserError("WRONG_DOCUMENT")
    published, closes = document.get("publication_date"), document.get("comments_close_on")
    if not published or not closes:
        return "MISSING_DATES"
    if str(date.fromisoformat(published)) != published or str(date.fromisoformat(closes)) != closes:
        raise gl.vm.UserError("INVALID_DATES")
    return json.dumps([published, closes])


class DocketLoom(gl.Contract):
    total: u256
    records: TreeMap[u256, str]

    def __init__(self):
        self.total = u256(0)

    def _load(self, identifier: u256) -> dict:
        if identifier not in self.records:
            raise gl.vm.UserError("UNKNOWN_DOSSIER")
        return json.loads(self.records[identifier])

    def _save(self, identifier: u256, record: dict):
        self.records[identifier] = json.dumps(record, sort_keys=True)

    def _actor(self) -> str:
        return str(gl.message.sender_address).lower()

    def _day(self) -> str:
        return datetime.fromisoformat(gl.message_raw["datetime"]).date().isoformat()

    def _check(self, number: str) -> tuple:
        def source() -> str:
            return fetch_window(number)

        result = gl.eq_principle.strict_eq(source)
        if result in ("MISSING_DATES", "NOT_FOUND"):
            return result, "", ""
        published, closes = json.loads(result)
        day = self._day()
        if day < published:
            return "NOT_PUBLISHED", published, closes
        if day >= closes:
            return "INTERNAL_CUTOFF_PASSED", published, closes
        return "OPEN_WINDOW", published, closes

    @gl.public.write
    def create(self, number: str, reviewer: str, digest: str):
        owner = self._actor()
        reviewer = str(Address(reviewer)).lower()
        if not re.fullmatch(r"(?:20[0-9]{2}|[0-9]{2})-[0-9]{3,7}", number):
            raise gl.vm.UserError("INVALID_DOCKET_NUMBER")
        if owner == reviewer or reviewer == "0x" + "0" * 40:
            raise gl.vm.UserError("SEPARATE_REVIEWER_REQUIRED")
        if not re.fullmatch(r"[0-9a-f]{64}", digest) or digest == "0" * 64:
            raise gl.vm.UserError("INVALID_DRAFT_DIGEST")
        self.total = u256(self.total + 1)
        self._save(self.total, {"owner": owner, "reviewer": reviewer, "number": number,
            "digest": digest, "state": "PROPOSED", "reason": "", "published": "",
            "closes": "", "reviewed_day": "", "issued_day": ""})

    @gl.public.write
    def inspect(self, identifier: u256):
        record = self._load(identifier)
        if self._actor() != record["reviewer"] or record["state"] != "PROPOSED":
            raise gl.vm.UserError("REVIEWER_AND_PROPOSAL_REQUIRED")
        reason, published, closes = self._check(record["number"])
        record.update(state="READY" if reason == "OPEN_WINDOW" else "HELD",
                      reason=reason, published=published, closes=closes)
        self._save(identifier, record)

    @gl.public.write
    def approve(self, identifier: u256, digest: str):
        record = self._load(identifier)
        if self._actor() != record["reviewer"] or record["state"] != "READY":
            raise gl.vm.UserError("REVIEWER_AND_READY_REQUIRED")
        if digest != record["digest"]:
            raise gl.vm.UserError("DRAFT_CHANGED")
        day = self._day()
        if day >= record["closes"]:
            raise gl.vm.UserError("INTERNAL_CUTOFF_PASSED")
        record.update(state="APPROVED", reviewed_day=day)
        self._save(identifier, record)

    @gl.public.write
    def issue(self, identifier: u256):
        record = self._load(identifier)
        if self._actor() != record["owner"] or record["state"] != "APPROVED":
            raise gl.vm.UserError("OWNER_AND_APPROVAL_REQUIRED")
        reason, published, closes = self._check(record["number"])
        changed = (published, closes) != (record["published"], record["closes"])
        if reason != "OPEN_WINDOW" or changed:
            record.update(state="HELD", reason=reason if reason != "OPEN_WINDOW" else "WINDOW_CHANGED")
        else:
            record.update(state="ISSUED", issued_day=self._day())
        self._save(identifier, record)

    @gl.public.view
    def count(self) -> u256:
        return self.total

    @gl.public.view
    def dossier(self, identifier: u256) -> str:
        return self.records.get(identifier, "")
