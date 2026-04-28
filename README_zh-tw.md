# ArmyNotebook

[English](./README.md) | 한국어(번체 기반)

**面向文件的本地 AI 筆記應用**

문서로부터 지능형 노트북을 만드는 AI 지식 관리 애플리케이션입니다.

## 기능

- PDF, TXT, MD, DOCX, HTML, 오디오, 비디오 URL 지원
- 요약, FAQ, 학습 가이드, 개요, 타임라인, 용어집, 퀴즈, 마인드맵, 인포그래픽, 팟캐스트 스크립트 생성
- OpenAI, Ollama, 호환 API 지원
- 로컬 SQLite 저장 및 선택적 클라우드 백엔드

## 시작하기

### 요구 사항

- Go 1.23 이상
- OpenAI API 키 또는 로컬 Ollama
- 선택 사항: `markitdown`, `yt-dlp`, `vosk-transcriber`

### 실행

```bash
git clone https://github.com/khstar1004/NoteBookLM-Closed.git
cd notex
go mod tidy
go run . -server
```

브라우저에서 `http://localhost:8081`을 엽니다.

## 설정

`.env.example`을 `.env`로 복사한 뒤 제공자를 설정합니다. 로컬 기본값은 `LLM_MODE=ollama`, `OLLAMA_MODEL=qwen3.5:9b`, `OLLAMA_THINK=false`, `OLLAMA_NUM_PREDICT=8192`입니다.

- OpenAI: `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`
- Ollama: `OLLAMA_BASE_URL=http://localhost:11434`, `OLLAMA_MODEL=qwen3.5:9b`, `OLLAMA_THINK=false`, `OLLAMA_NUM_PREDICT=8192`
- 선택 사항: `GOOGLE_API_KEY`, `ENABLE_VOSK_TRANSCRIBER`

## 사용법

- 노트북을 만들고 자료를 추가합니다.
- `CHAT` 탭에서 질문합니다.
- 변환 카드를 눌러 원하는 노트를 생성합니다.

## 개발

```bash
go test -v ./...
go build -o notex .
go fmt ./...
go vet ./...
golangci-lint run
```
