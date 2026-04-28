import sys

try:
    import pdfplumber
except Exception as exc:
    print(f"pdfplumber is not available: {exc}", file=sys.stderr)
    sys.exit(3)


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: extract_pdf_text.py <pdf-path>", file=sys.stderr)
        return 2

    pdf_path = sys.argv[1]
    pages = []

    with pdfplumber.open(pdf_path) as pdf:
        for index, page in enumerate(pdf.pages, start=1):
            text = page.extract_text(x_tolerance=1, y_tolerance=3) or ""
            text = text.strip()
            if text:
                pages.append(f"## Page {index}\n\n{text}")

    output = "\n\n".join(pages).strip()
    if not output:
        print("pdfplumber extracted no text", file=sys.stderr)
        return 4

    print(output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
