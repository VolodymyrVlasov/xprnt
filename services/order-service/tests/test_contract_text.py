"""The answers of admin-v2 (features/contracts/serverTexts.test.ts writes the file)."""
import json
from pathlib import Path

from src.services import contract_text as t

SAME = json.loads((Path(__file__).parent / "data" / "contracts.json").read_text(encoding="utf-8"))


def test_the_same_as_in_the_panel():
    for x in SAME["payTexts"]:
        assert t.pay_text(x["pay"]) == x["text"]
    text = t.TEXTS["contract"]
    values = {
        "site": "x.example", "phone": "0800", "seller": "ТОВ «А», від імені якого діє директор [директор]", "buyer": "Б",
        "vat_text": "без ПДВ", "contract_no": "07/2026", "addendum_no": "1",
    }
    for x in SAME["sheets"]:
        full = {**values, **t.term_values(x["terms"], x["prolong"])}
        sheet = t.build_sheet(text["title"], text["sections"], full, text["preamble"], x["terms"]["pay"], "м. Київ", "01.12.2026", ["А", "Б"])
        assert sheet == x["sheet"]
    s = SAME["strange"]
    assert t.build_sheet("Т {contract_no}", s["sections"], values) == s["sheet"]
    assert t.places(s["sections"]) == s["places"]
    assert t.service_words(s["sections"], "Послуга") == s["words"]
    assert t.unknown_vars(s["sections"], "contract") == s["unknown"]
    for x in SAME["days"]:
        assert t.terms_on(x["contract"], x["day"]) == x["terms"]
        assert t.state_on(x["contract"], x["day"], 60) == x["state"], x
    for x in SAME["errors"]:
        assert t.terms_error(x["terms"], "2026-12-01") == x["error"]
    for x in SAME["numbers"]:
        assert t.next_number(x["used"], x["year"]) == x["next"]
