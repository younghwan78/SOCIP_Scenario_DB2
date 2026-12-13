"""review_detail / detail_sources: the review session's view of a Timing Budget case, tolerant of report changes."""

from scenario_db.api.services.review_surface import detail_sources, groups
from scenario_db.api.services.scenario_whatif import review_detail, stage_rows


def report():
    return {
        "period_ms": 33.333,
        "verdict": {"status": "ok"},
        "stages": [
            {"id": "rt", "name": "RT", "budget_ms": 30.0, "hw_ms": 18.0, "sw_ms": 1.0, "fill_pct": None},
            {"id": "output", "name": "Output", "budget_ms": 30.0, "hw_ms": 26.0, "sw_ms": 0.0},
        ],
        "ips": [{"node": "msnr", "stage": "rt", "set_clock_mhz": 133.0, "required_clock_mhz": 120.5,
                 "hw_ms": 4.1, "power_mw": 12.0, "extra": "ignored"}],
        "timeline": [{"node": "msnr", "frame": 3, "start_ms": 1.0, "end_ms": 5.1, "type": "hw", "stage": "rt"},
                     {"node": "csis", "frame": 2, "start_ms": 0.0, "end_ms": 5.8, "type": "hw", "stage": "rt"}],
    }


def test_detail_orders_stages_tightest_first_and_keeps_the_first_frame():
    d = review_detail(report())
    assert [s["id"] for s in d["stages"]] == ["output", "rt"]   # slack 4 ms < 12 ms
    assert [{k: v for k, v in s.items() if k != "throughput"} for s in d["stages"]] == stage_rows(report())
    assert d["verdict"] == "ok" and d["ips"][0]["required_clock_mhz"] == 120.5 and "extra" not in d["ips"][0]
    assert [e["node"] for e in d["timeline"]] == ["csis"]       # lowest frame present, not a fixed index


def test_a_changed_report_narrows_the_detail_instead_of_failing():
    changed = {"period_ms": 16.7, "stages": [{"id": "rt"}], "ips": ["bad", {"node": None}], "timeline": [{"frame": "x"}]}
    d = review_detail(changed)
    assert d == {"period_ms": 16.7, "verdict": None, "stages": [], "ips": [], "timeline": []}
    assert detail_sources(d, "base", "s", "기준") == {}


def test_sources_skip_missing_values_and_cite_only_real_changes():
    base = review_detail(report())
    moved = report()
    moved["ips"][0] = {**moved["ips"][0], "set_clock_mhz": 133.2, "power_mw": 15.0}
    data = detail_sources(review_detail(moved), "c", "src", "fps 30", base)
    assert "c.stage.rt.fill_pct" not in data                     # None is not a number
    assert data["c.ip.msnr.set_clock_mhz"]["label"] == "msnr [rt] 설정 clock · fps 30"
    assert "c.delta.ip.msnr.set_clock_mhz" not in data           # 0.2 MHz: below the 0.5 MHz step
    assert data["c.delta.ip.msnr.power_mw"]["value"] == 3.0
    assert data["c.delta.stage.output.slack_ms"]["value"] == 0.0
    assert groups(data) == {"c.stage": 8, "c.ip": 4, "c.tl": 1, "c.delta": 3}


def test_values_carry_their_definition():
    r = report()
    r["stages"].append({"id": "nrt", "name": "NRT", "budget_ms": 25.0, "hw_ms": 6.1, "sw_ms": 11.1, "fill_pct": 207.0,
                        "longest_sw_ms": 5.6, "throughput": "pipelined"})
    r["ips"].append({"node": "mcsc", "stage": "nrt", "set_clock_mhz": 266.0, "required_clock_mhz": 200.0,
                     "hw_ms": 18.5, "standalone_hw_ms": 6.2, "otf_group": "mcsc+msnr", "power_mw": 14.0})
    data = detail_sources(review_detail(r), "base", "s", "기준")
    assert data["base.stage.nrt.slack_ms"]["note"].startswith("여유 = 주기 − 가장 긴 SW 작업")
    assert data["base.stage.rt.slack_ms"]["note"].startswith("여유 = 예산 − HW")
    assert "100%를 넘어도" in data["base.stage.nrt.fill_pct"]["note"]
    assert "mcsc+msnr" in data["base.ip.mcsc.hw_ms"]["note"] and data["base.ip.mcsc.standalone_hw_ms"]["value"] == 6.2
    assert "base.ip.msnr.standalone_hw_ms" not in data          # not OTF-linked: no separate standalone row
