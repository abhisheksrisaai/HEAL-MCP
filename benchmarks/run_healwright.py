import json
import sys

from healwright.analyzer import SelectorAnalyzer
from healwright.models import DOMSnapshot

request = json.load(sys.stdin)
snapshot = DOMSnapshot(url=request["url"], elements=request["elements"])
result = SelectorAnalyzer().analyze(request["old"], snapshot)
print(result.model_dump_json())
