from pathlib import Path
import re
import sys
from urllib.parse import unquote

ROOT = Path.cwd().resolve()
LINK_RE = re.compile(r"!?(?:\[[^\]]*\])\(([^)]+)\)")
ROW_RE = re.compile(r"^\|\s*(\d+)\s*\|")


def validate_markdown_links():
    errors = []
    files = sorted(ROOT.rglob("*.md"))

    for source in files:
        if any(part in {".git", ".venv", "node_modules"} for part in source.parts):
            continue

        content = source.read_text(encoding="utf-8")
        for match in LINK_RE.finditer(content):
            raw_target = match.group(1).strip().split()[0].strip("<>")
            if not raw_target or raw_target.startswith("#"):
                continue
            if re.match(r"^(https?://|mailto:|tel:|data:)", raw_target, re.I):
                continue

            target_text = unquote(raw_target.split("#", 1)[0].split("?", 1)[0])
            if not target_text:
                continue

            target = (source.parent / target_text).resolve()
            if not target.is_relative_to(ROOT) or not target.exists():
                errors.append(f"{source.relative_to(ROOT)}: broken link -> {raw_target}")

    return errors


def validate_decision_matrix():
    matrix = ROOT / "docs" / "DECISION_VERIFICATION_MATRIX.md"
    if not matrix.exists():
        return ["Missing docs/DECISION_VERIFICATION_MATRIX.md"]

    numbers = []
    for line in matrix.read_text(encoding="utf-8").splitlines():
        match = ROW_RE.match(line)
        if match:
            numbers.append(int(match.group(1)))

    expected = list(range(1, 107))
    if sorted(numbers) != expected:
        missing = sorted(set(expected) - set(numbers))
        duplicates = sorted({n for n in numbers if numbers.count(n) > 1})
        unexpected = sorted(set(numbers) - set(expected))
        return [
            "Decision matrix must contain each decision number 1–106 exactly once. "
            f"Missing={missing}, duplicates={duplicates}, unexpected={unexpected}"
        ]
    return []


def main():
    errors = validate_markdown_links() + validate_decision_matrix()
    if errors:
        print("\n".join(errors))
        return 1

    print("Documentation checks passed: internal Markdown links are valid and decisions 1–106 appear exactly once.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
