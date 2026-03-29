# ArmyNotebook

[English](./README.md) | 한국어

**문서용 로컬 AI 노트 앱**

문서를 기반으로 지능형 노트북을 만드는 AI 지식 관리 애플리케이션입니다.

## 주요 기능

- PDF, TXT, MD, DOCX, HTML, 오디오, 비디오 URL 지원
- 문서 요약, FAQ, 학습 가이드, 개요, 타임라인, 용어집, 퀴즈, 마인드맵, 인포그래픽, 팟캐스트 스크립트 생성
- OpenAI, Ollama, 호환 API 지원
- 로컬 SQLite 저장과 선택적 클라우드 백엔드

## 빠른 시작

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

브라우저에서 `http://localhost:8080`을 엽니다.

## 설정

`.env.example`을 `.env`로 복사한 뒤 LLM 제공자를 설정합니다.

처음 실행하기 전에 `.env`에서 `JWT_SECRET`과 `LOCAL_ADMIN_PASSWORD`를 반드시 바꾸세요.
나중에 `SERVER_HOST`를 `0.0.0.0`으로 바꿔 외부에 열 경우, 기본 인증값을 그대로 두면 서버가 시작되지 않습니다.

- OpenAI: `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`
- Ollama: `OLLAMA_BASE_URL`, `OLLAMA_MODEL`
- 선택 사항: `GOOGLE_API_KEY`(인포그래픽), `ENABLE_VOSK_TRANSCRIBER`(오디오 전사)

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
