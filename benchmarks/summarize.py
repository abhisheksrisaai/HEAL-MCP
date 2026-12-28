"""Print the v2 category table from a HEAL_V2_OUTPUT artifact."""
import json
import sys
from collections import Counter
from pathlib import Path

rows = json.loads(Path(sys.argv[1]).read_text())
print("| Category | Repairs | Safe stops | Misses | False passes | Precision | Recall | Miss rate |")
print("|---|---:|---:|---:|---:|---:|---:|---:|")
def rate(a,b):
    return f"{a/b:.1%}" if b else "—"
for category in sorted({row["category"] for row in rows}) + ["Total"]:
    counts = Counter(row["outcome"] for row in rows if category in ("Total",row["category"]))
    a,b,c,d = [counts[key] for key in ("correct_repair","correct_refusal","missed_repair","false_pass")]
    print(f"| {category} | {a} | {b} | {c} | {d} | {rate(a,a+d)} | {rate(a,a+c)} | {rate(c,a+c)} |")
