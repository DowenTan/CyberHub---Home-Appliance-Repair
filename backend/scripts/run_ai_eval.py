"""CI runner for CyberHub AI Evaluation Harness (F7)."""

import sys
import pytest


def main() -> int:
    code = pytest.main(["backend/tests/ai_eval", "-v"])
    if code != 0:
        print(f"AI evaluation suite failed with exit code {code}")
    return code


if __name__ == "__main__":
    sys.exit(main())
