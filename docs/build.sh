#!/usr/bin/env bash
# 똑바로 문서 빌드 스크립트 — Markdown(+mermaid+SVG) → PDF
# 사용법: ./build.sh  (docs 디렉토리 안에서 실행)
# 요구사항: pandoc, mermaid-filter, xelatex, rsvg-convert, Google Chrome

set -euo pipefail
cd "$(dirname "$0")"

export PATH="/Library/TeX/texbin:$PATH"
export PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

PANDOC_OPTS=(
  --pdf-engine=tectonic
  -F mermaid-filter
  -V mainfont="Apple SD Gothic Neo"
  -V geometry:margin=2.2cm
  -V fontsize=11pt
  -V colorlinks=true
  -V linkcolor=NavyBlue
  --toc --toc-depth=2
  --resource-path=.
)

for md in 01_기획안 02_기능명세서 03_IA_및_화면설계서; do
  echo "== building ${md}.pdf"
  pandoc "${md}.md" -o "${md}.pdf" "${PANDOC_OPTS[@]}"
done

echo "done:"
ls -la ./*.pdf
