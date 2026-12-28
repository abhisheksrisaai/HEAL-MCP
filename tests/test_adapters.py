import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from test_features import COMMAND


class AdapterValidation(unittest.TestCase):
    def test_adapter_shapes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "foreign.json"
            target = dict(role="button", name="Save", scope="Profile")
            for driver in ("Cypress", "Selenium", "WebdriverIO", "Puppeteer"):
                with self.subTest(driver=driver):
                    payload = dict(evidenceVersion=1, failure="locator_missing", knownTarget=target,
                                   candidates=[dict(id="0", **target), dict(id="1", role="button", name="Save", scope="Other")])
                    path.write_text(json.dumps(payload))
                    self.assertTrue(json.loads(subprocess.check_output([COMMAND,"validate","--evidence",path]))["valid"])
            payload["candidates"][1]["id"] = "0"
            path.write_text(json.dumps(payload))
            self.assertNotEqual(subprocess.run([COMMAND,"validate","--evidence",path]).returncode, 0)
