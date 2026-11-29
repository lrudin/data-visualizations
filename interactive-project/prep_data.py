"""
Build data/app.json for the "Who works next to AI?" interactive.

Inputs (all in one raw-data folder, default ../static-project/data/raw — change with --raw):
    ilostat_emp_occ_1digit.csv         from download_data.py
    worldbank_countries.csv            from download_data.py
    oecd_ict_business_ai.csv           from download_data.py / OECD Data Explorer
    POLAND_FINAL_6digit_scores.xlsx    from https://github.com/pgmyrek/POLAND_2025_GenAI_scores_6digit_occupations

Run from this folder:
    uv run --with pandas --with openpyxl prep_data.py --raw ../static-project/data/raw
"""

import argparse
import json
import math
from pathlib import Path

import pandas as pd

ISCO = ["Managers", "Professionals", "Technicians", "Clerical support", "Service & sales",
        "Agricultural", "Craft & trades", "Machine operators", "Elementary"]
CATEGORIES = [  # lowest to highest exposure, as defined by the ILO (Gmyrek et al. 2025)
    ("none", "Not exposed", "Not Exposed"),
    ("minimal", "Minimal exposure", "Minimal Exposure"),
    ("g1", "Gradient 1", "Exposed: Gradient 1"),
    ("g2", "Gradient 2", "Exposed: Gradient 2"),
    ("g3", "Gradient 3", "Exposed: Gradient 3"),
    ("g4", "Gradient 4", "Exposed: Gradient 4"),
]
MIN_YEAR = 2015          # skip countries whose latest occupation data is older than this
MIN_WORKERS = 500        # thousands: skip very small countries (noisy survey estimates)
OECD_SIZE = "10 or more"


def exposure(raw: Path):
    """Share of each ISCO major group's occupations in each exposure category, plus a job list."""
    df = pd.read_excel(raw / "POLAND_FINAL_6digit_scores.xlsx",
                       usecols=["Kod", "Occupation Title", "isco08_1d", "potential25", "mean6d_pl"])
    occ = df.drop_duplicates("Kod").dropna(subset=["isco08_1d", "potential25"])  # one row per occupation
    occ["isco"] = occ["isco08_1d"].astype(int)
    occ["cat"] = occ["potential25"].map({src: cid for cid, _, src in CATEGORIES})

    # Each Polish occupation counts equally within its group (no employment weights available)
    counts = pd.crosstab(occ["isco"], occ["cat"]).reindex(columns=[c[0] for c in CATEGORIES], fill_value=0)
    mix = counts.div(counts.sum(axis=1), axis=0).round(4)
    groups = [{"isco": i, "label": ISCO[i - 1], "n_occupations": int(counts.loc[i].sum()),
               "mix": mix.loc[i].to_dict()} for i in range(1, 10)]

    jobs = (occ.drop_duplicates("Occupation Title")
            .sort_values("Occupation Title")
            .apply(lambda r: {"title": r["Occupation Title"].strip(), "isco": r["isco"],
                              "cat": r["cat"], "score": round(float(r["mean6d_pl"]), 2)}, axis=1)
            .tolist())
    return groups, jobs


def employment(raw: Path):
    """Latest-year employment (thousands) by sex and ISCO-08 major group, one entry per country."""
    occ = pd.read_csv(raw / "ilostat_emp_occ_1digit.csv", low_memory=False)
    occ = occ[occ["classif1"].str.match(r"^OCU_ISCO08_[1-9]$")].rename(
        columns={"ref_area": "iso3", "time": "year", "obs_value": "emp"})
    occ = occ[occ["source"] == occ.groupby(["iso3", "year"])["source"].transform("first")]
    occ["isco"] = occ["classif1"].str[-1].astype(int)
    occ["sex"] = occ["sex"].map({"SEX_T": "all", "SEX_F": "women", "SEX_M": "men"})

    # Keep country-years that have all 9 groups for all three sex categories
    complete = occ.groupby(["iso3", "year"]).filter(lambda g: len(g[["sex", "isco"]].drop_duplicates()) == 27)
    latest = complete[complete["year"] == complete.groupby("iso3")["year"].transform("max")]
    latest = latest[latest["year"] >= MIN_YEAR]

    # Real countries only (drops ILOSTAT regional totals like X12), with names and income groups
    wb = pd.read_csv(raw / "worldbank_countries.csv")[["iso3", "country", "income_group"]]
    latest = latest.merge(wb, on="iso3", how="inner")

    out = []
    for iso3, g in latest.groupby("iso3"):
        emp = {s: g[g["sex"] == s].set_index("isco")["emp"].reindex(range(1, 10)).round(1).tolist()
               for s in ("all", "women", "men")}
        if sum(emp["all"]) < MIN_WORKERS:
            continue
        if any(v != v for v in sum(emp.values(), [])):  # skip countries with a missing value (NaN)
            continue
        out.append({"iso3": iso3, "name": g["country"].iloc[0], "year": int(g["year"].iloc[0]),
                    "income": g["income_group"].iloc[0], "emp": emp})
    return sorted(out, key=lambda c: c["name"])


def oecd(raw: Path):
    """Share of businesses using AI, latest year per country."""
    ai = pd.read_csv(raw / "oecd_ict_business_ai.csv")
    ai = ai[(ai["MEASURE"] == "G14_B") & (ai["Employment size class"] == OECD_SIZE)]
    activities = ai["Economic activity"].unique().tolist()
    totals = [a for a in activities if a.lower().startswith("total")]
    activity = totals[0] if totals else ("Manufacturing" if "Manufacturing" in activities else activities[0])
    ai = ai[ai["Economic activity"] == activity].dropna(subset=["OBS_VALUE"])
    ai = ai[ai["TIME_PERIOD"] == ai.groupby("REF_AREA")["TIME_PERIOD"].transform("max")]
    ai["Reference area"] = ai["Reference area"].replace({"European Union (27 countries)": "EU-27 average"})
    rows = [{"iso3": r["REF_AREA"], "name": r["Reference area"], "year": int(r["TIME_PERIOD"]),
             "share": round(r["OBS_VALUE"] / 100, 4)} for _, r in ai.iterrows()]
    return activity, sorted(rows, key=lambda r: -r["share"])


def clean(x):
    """Replace NaN with null: browsers reject JSON files that contain NaN."""
    if isinstance(x, float) and math.isnan(x):
        return None
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, list):
        return [clean(v) for v in x]
    return x


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="../static-project/data/raw", help="folder with the raw data files")
    ap.add_argument("--out", default="data/app.json")
    args = ap.parse_args()
    raw = Path(args.raw)

    groups, jobs = exposure(raw)
    countries = employment(raw)
    activity, business = oecd(raw)

    app = {
        "categories": [{"id": cid, "label": label} for cid, label, _ in CATEGORIES],
        "groups": groups,
        "countries": countries,
        "jobs": jobs,
        "oecd": {"activity": activity, "size": OECD_SIZE, "countries": business},
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clean(app), separators=(",", ":"), ensure_ascii=False, allow_nan=False))

    print(f"{len(countries)} countries, {len(jobs)} job titles, {len(business)} OECD rows ({activity})")
    print(f"Wrote {out} ({out.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()