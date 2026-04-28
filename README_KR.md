# ArmyNotebook

[English](./README.md) | 한국어

**문서용 로컬 AI 노트 앱**

문서를 기반으로 지능형 노트북을 만드는 AI 지식 관리 애플리케이션입니다.

## 주요 기능

- PDF, TXT, MD, DOCX, HTML, 오디오, 비디오 URL 지원
- 문서 요약, FAQ, 학습 가이드, 개요, 타임라인, 용어집, 퀴즈, 마인드맵, 인포그래픽, 팟캐스트 스크립트 생성
- OpenAI, Ollama, Codex CLI, OpenAI 호환 로컬 HTTP API 지원
- 로컬 SQLite 저장과 선택적 클라우드 백엔드

## 빠른 시작

### 요구 사항

- Go 1.23 이상
- Node.js 20 이상(URL 본문 추출용 vendored Defuddle 실행)
- OpenAI API 키, 로컬 Ollama, 로컬 Codex CLI, 또는 OpenAI 호환 로컬 HTTP 서버
- 선택 사항: `markitdown`, `pdfplumber`, `yt-dlp`, `vosk-transcriber`

### 실행

```bash
git clone https://github.com/khstar1004/NoteBookLM-Closed.git
cd notex
go mod tidy
go run . -server
```

브라우저에서 `http://localhost:8081`을 엽니다.

## 설정

`.env.example`을 `.env`로 복사한 뒤 `LLM_MODE`와 해당 백엔드를 설정합니다. 현재 로컬 기본값은 `LLM_MODE=ollama`, `OLLAMA_BASE_URL=http://localhost:11434`, `OLLAMA_MODEL=qwen3.5:9b`, `OLLAMA_THINK=false`, `OLLAMA_NUM_PREDICT=8192`입니다.

처음 실행하기 전에 `.env`에서 `JWT_SECRET`과 `LOCAL_ADMIN_PASSWORD`를 반드시 바꾸세요.
나중에 `SERVER_HOST`를 `0.0.0.0`으로 바꿔 외부에 열 경우, 기본 인증값을 그대로 두면 서버가 시작되지 않습니다.
`ENABLE_HASH_ID_API`는 기본적으로 꺼져 있습니다. 신뢰 가능한 로컬 자동화에서만 켜고, `X-Hash-ID` 헤더로만 전달하며, 서버는 localhost에만 바인딩하세요.

- 공통: `LLM_MODE=legacy|openai|ollama|codex_cli|local_http`
- OpenAI: `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`
- Ollama: `OLLAMA_BASE_URL=http://localhost:11434`, `OLLAMA_MODEL=qwen3.5:9b`, `OLLAMA_THINK=false`, `OLLAMA_NUM_PREDICT=8192`
- Codex CLI: `CODEX_CLI_PATH`, `CODEX_MODEL`, `CODEX_REASONING_EFFORT`, `CODEX_WORKDIR`
- 선택 사항: 짧은 질의를 빠르게 처리하려면 `CODEX_SIMPLE_QA_ENABLED`, `CODEX_SIMPLE_QA_MODEL`, `CODEX_SIMPLE_QA_REASONING_EFFORT`
- 로컬 HTTP LLM: `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`, `LOCAL_LLM_API_KEY`
- 선택 사항: `GEMINI_IMAGE_MODEL`, `GEMINI_IMAGE_MODEL_API_KEY`(인포그래픽 및 PPT 슬라이드 이미지), `GOOGLE_API_KEY`(기존 호환), `ENABLE_VOSK_TRANSCRIBER`(오디오 전사), `ENABLE_HASH_ID_API`(localhost 전용 자동화 API)

로컬 Ollama 사용 시 먼저 `ollama pull qwen3.5:9b`로 모델을 준비하고 `ollama serve`가 실행 중인지 확인하세요.
로컬 Codex 모드는 선택 사항이며, 격리된 런타임 디렉터리에서 read-only로 실행됩니다.
제한된 OpenAI API 키를 쓰는 경우에는 `api.model.read` scope가 있어야 Codex CLI가 시작 시 모델 목록을 읽을 수 있습니다.
이 머신의 Codex CLI 인증 모드가 `chatgpt`이면, 이제 앱이 자식 `codex.exe` 실행 시 `.env`의 `OPENAI_*` 값을 제거해서 제한된 API 키가 로컬 Codex 로그인보다 우선 적용되지 않도록 합니다.
짧고 단순한 노트북 Q&A만 더 빠르게 처리하고 싶다면 `CODEX_SIMPLE_QA_ENABLED=true`로 켜서 `gpt-5.3-codex-spark` 같은 빠른 모델로만 분기시킬 수 있습니다.
국방망처럼 내부 호스팅 LLM만 써야 하는 환경에서는 `LLM_MODE=local_http`와
`LOCAL_LLM_BASE_URL=http://<현재IP>:8001/v1` 형태로 운용하면 됩니다.
같은 머신에서 띄운 서버라면 `http://127.0.0.1:<포트>/v1`를 우선 사용하고, 실제로 떠 있지 않다면 `LOCAL_LLM_BASE_URL`은 비워 두세요.

URL 자료 추출은 `tools/url-extractor`에 반입된 Defuddle와 Node 의존성을 사용합니다. 운영망에서는 `tools/url-extractor/node_modules`를 함께 배포하면 npm 설치나 외부 CDN 없이 동작합니다.
PDF가 CID 문자 덤프로 깨질 때는 `tools/pdf-extractor/extract_pdf_text.py`가 Python `pdfplumber`로 대체 추출을 시도합니다. 운영망에는 Python과 `pdfplumber` 패키지를 함께 반입하세요.

## 사용

- 새 노트북을 만들고 자료를 추가합니다.
- `CHAT` 탭에서 질문합니다.
- 변환 카드를 눌러 요약, FAQ, 학습 가이드 등을 생성합니다.

## 개발

```bash
go test -v ./...
go build -o notex .
go fmt ./...
go vet ./...
golangci-lint run
```
