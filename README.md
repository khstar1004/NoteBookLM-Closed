# ArmyNotebook

English | [한국어](./README_KR.md) | [한국어(번체)](./README_zh-tw.md)

<div align="center">

**A local AI notebook app for your documents**

[![Go](https://img.shields.io/badge/Go-1.23+-00ADD8?style=flat&logo=go)](https://golang.org/)

An AI-powered knowledge management application that lets you create notebooks from your documents.

![](docs/note2.png)

</div>

## ✨ Features

- 📚 **Multiple Source Types** - Upload PDFs, text files, Markdown, DOCX, HTML documents, audio files (MP3, WAV, M4A, etc.), and video URLs (YouTube, Bilibili with automatic subtitle extraction)
- 🤖 **AI-Powered Chat** - Ask questions and get answers based on your sources
- ✨ **Multiple Transformations** - Generate summaries, FAQs, study guides, outlines, timelines, glossaries, quizzes, mindmaps, infographics and podcast scripts
- 📊 **Infographic Generation** - Create beautiful, hand-drawn style infographics from your content using Google's Gemini Nano Banana
- 🎙️ **Podcast Generation** - Create engaging podcast scripts from your content
- 💾 **Full Privacy** - Local SQLite storage, optional cloud backends
- 🔄 **Multi-Model Support** - Works with OpenAI, Ollama, local Codex CLI, and OpenAI-compatible local HTTP APIs
- 🎨 **Academic Brutalist Design** - Distinctive, research-focused interface

## 🚀 Quick Start

### Prerequisites

- Go 1.23 or later
- Node.js 20 or later for the vendored Defuddle URL extractor
- An OpenAI API key, local Ollama, local Codex CLI, or an OpenAI-compatible local HTTP server
- [markitdown](https://github.com/microsoft/markitdown) (optional, for better document conversion)
- `pdfplumber` for Python (optional fallback when PDF text extraction produces CID dumps)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) (optional, for extracting subtitles from YouTube and Bilibili videos)
- [vosk-transcriber](https://github.com/alphacep/vosk-transcriber) (optional, for transcribing audio files to text)

URL source extraction uses the offline-vendored Defuddle tool under `tools/url-extractor`. Deploy `tools/url-extractor/node_modules` with the app in closed networks so no npm install or CDN access is needed at runtime.
When PDF text extraction produces CID dumps, `tools/pdf-extractor/extract_pdf_text.py` retries extraction with Python `pdfplumber`; deploy Python and `pdfplumber` with the app in closed networks.

### Installation

```bash
# Clone the repository
git clone https://github.com/khstar1004/NoteBookLM-Closed.git
cd notex

# Install dependencies
go mod tidy

# Run the server
go run . -server
```

Open your browser to `http://localhost:8081`

## ⚙️ Configuration

ArmyNotebook uses environment variables for configuration. The recommended way to configure the application is to create a `.env` file.

### Step 1: Create Configuration File

Copy the example configuration file to create your local configuration:

```bash
cp .env.example .env
```

Before first run, set `JWT_SECRET` and `LOCAL_ADMIN_PASSWORD` in `.env`.
If you later expose the app beyond your machine by changing `SERVER_HOST` to `0.0.0.0`, the server now rejects the built-in defaults for those values.
`ENABLE_HASH_ID_API` is disabled by default. Only enable it for trusted local automation, pass the secret through the `X-Hash-ID` header, and keep the server bound to localhost.

### Step 2: Configure Your LLM Provider

Edit the `.env` file, set `LLM_MODE`, and configure **one** of the following text backends. The checked-in local default is Ollama at `http://localhost:11434` with `qwen3.5:9b`.

#### Option A: Using Ollama (Local, Free)

Ollama runs locally on your machine and is completely free, but requires a capable computer.

1. Install Ollama from [https://ollama.com](https://ollama.com)
2. Pull the local model: `ollama pull qwen3.5:9b`
3. Start Ollama: `ollama serve`
4. Edit `.env` and configure:

```env
# Ollama Configuration
LLM_MODE=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen3.5:9b
OLLAMA_THINK=false
OLLAMA_NUM_PREDICT=8192
```

**Available Ollama Models:**

- `qwen3.5:9b` - Default local model for this repo
- `llama3.2` - Small local general-purpose model
- `qwen2.5` - Excellent for Chinese content
- `mistral` - Good English performance
- `codellama` - Specialized for code

**Tips:**

- Ollama models run entirely on your machine - no data leaves your computer
- `OLLAMA_THINK=false` keeps Qwen reasoning output out of app responses
- `OLLAMA_NUM_PREDICT=8192` gives the model enough room for longer notebook answers
- Make sure Ollama is running before starting ArmyNotebook
- Larger models require more RAM and CPU

#### Option B: Using OpenAI (Cloud-based)

OpenAI provides high-quality models but requires an API key and charges per usage.

1. Get an API key from [https://platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Edit `.env` and configure:

```env
# OpenAI Configuration
LLM_MODE=openai
OPENAI_API_KEY=sk-your-actual-api-key-here
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
EMBEDDING_MODEL=text-embedding-3-small
```

**Available OpenAI Models:**

- `gpt-4o-mini` - Fast and cost-effective
- `gpt-4o` - Most capable
- `gpt-3.5-turbo` - Legacy option

**Tips:**

- You can also use compatible OpenAI APIs like Azure OpenAI or other providers by changing `OPENAI_BASE_URL`
- For example, to use DeepSeek: `OPENAI_BASE_URL=https://api.deepseek.com/v1` and `OPENAI_MODEL=deepseek-chat`

#### Option C: Using Codex CLI (Local)

Codex CLI lets the app use a locally installed Codex runtime in an isolated read-only working directory.

```env
LLM_MODE=codex_cli
CODEX_CLI_PATH=
CODEX_MODEL=gpt-5.2
CODEX_REASONING_EFFORT=xhigh
CODEX_SIMPLE_QA_ENABLED=false
CODEX_SIMPLE_QA_MODEL=gpt-5.3-codex-spark
CODEX_SIMPLE_QA_REASONING_EFFORT=low
CODEX_WORKDIR=./data/codex-runtime
```

If `CODEX_CLI_PATH` is empty on Windows, ArmyNotebook first looks for the bundled native `codex.exe` from the npm installation path.
Codex CLI also needs valid local OpenAI/Codex credentials. If you use a restricted API key, make sure it includes the `api.model.read` scope, otherwise Codex startup can fail before the first response is generated.
When the local Codex auth mode is ChatGPT, ArmyNotebook now strips inherited `OPENAI_*` variables from the child `codex.exe` process so a restricted `OPENAI_API_KEY` in `.env` does not accidentally override the local Codex login.
If chat latency matters more than maximum reasoning on short questions, enable `CODEX_SIMPLE_QA_ENABLED=true` so brief notebook Q&A can use the faster `gpt-5.3-codex-spark` profile while longer requests stay on the main Codex model.

#### Option D: Using an OpenAI-Compatible Local HTTP Server

Use this mode when the LLM must stay inside your network, for example on an internal defense network.

```env
LLM_MODE=local_http
LOCAL_LLM_BASE_URL=http://<current-ip>:8001/v1
LOCAL_LLM_MODEL=gpt-oss-20b
LOCAL_LLM_API_KEY=
```

Only set `LOCAL_LLM_BASE_URL` if that endpoint is actually reachable. If the server runs on the same machine, prefer `http://127.0.0.1:<port>/v1`.

### Step 3: Optional Image Generation

Image generation is disabled by default for offline/local operation. PPT generation uses self-contained HTML/CSS without external images.

To enable Gemini image generation explicitly:

```env
IMAGE_PROVIDER=gemini
GEMINI_IMAGE_MODEL=gemini-3.1-flash-image-preview
GEMINI_IMAGE_MODEL_API_KEY=your-gemini-image-api-key-here
```

Leave `GEMINI_TEXT_API_KEY` empty when you want text generation to stay on Ollama or another configured local LLM. If you already set `GOOGLE_API_KEY`, the app will keep using it as a fallback for Gemini image generation only.
Get your key from [https://makersuite.google.com/app/apikey](https://makersuite.google.com/app/apikey)

### Step 4: Run the Application

After configuring your `.env` file, simply run:

```bash
go run . -server
```

The application will automatically load your `.env` configuration and start at `http://localhost:8081`

### Build and Run (Optional)

If you prefer to build a binary instead of using `go run`:

```bash
go build -o notex .
./notex -server
```

## 📖 Usage

### Creating Notebooks

1. Click "New Notebook" in the header
2. Enter a name and optional description
3. Click "Create Notebook"

### Adding Sources

You can add content to your notebook in three ways:

**File Upload**

- Click the "+" button in the Sources panel
- Drag and drop or browse for files
- Supported: PDF, TXT, MD, DOCX, HTML
- Audio files: MP3, WAV, M4A, AAC, FLAC, OGG, WMA, OPUS (auto-transcribed to text)

**Paste Text**

- Select the "Text" tab
- Enter a title and paste your content

**From URL**

- Select the "URL" tab
- Enter the URL and optional title
- Supports web pages and video URLs (YouTube, Bilibili)
- For videos, subtitles are automatically extracted and used as content

### Chatting with Sources

1. Switch to the "CHAT" tab
2. Ask questions about your content
3. Responses include references to relevant sources

### Transformations

Click any transformation card to generate:

| Transformation | Description                                                  |
| -------------- | ------------------------------------------------------------ |
| 📝 Summary     | Condensed overview of your sources                           |
| ❓ FAQ         | Common questions and answers                                 |
| 📚 Study Guide | Educational material with learning objectives                |
| 🗂️ Outline     | Hierarchical structure of topics                             |
| 🎙️ Podcast     | Conversational script for audio content                      |
| 📅 Timeline    | Chronological events from sources                            |
| 📖 Glossary    | Key terms and definitions                                    |
| ✍️ Quiz        | Assessment questions with answer key                         |
| 📊 Infographic | Hand-drawn style visual representation of your content       |
| 🧠 Mindmap     | Visual hierarchical diagram of your sources using Mermaid.js |

Or use the custom prompt field for any other transformation.

### Additional Configuration Options

For advanced users, the `.env` file supports additional configuration options:

```env
# Server Configuration
SERVER_HOST=0.0.0.0
SERVER_PORT=8081

# Vector Store (default: sqlite)
# Options: sqlite, memory, supabase, postgres, redis
VECTOR_STORE_TYPE=sqlite

# RAG Processing
MAX_SOURCES=5          # Maximum sources to retrieve for context
CHUNK_SIZE=1000        # Document chunk size for processing
CHUNK_OVERLAP=200      # Overlap between chunks

# Document Conversion
ENABLE_MARKITDOWN=true  # Use Microsoft markitdown for better PDF/DOCX conversion

# Audio Transcription
ENABLE_VOSK_TRANSCRIBER=false  # Enable audio file transcription
VOSK_MODEL_PATH=/usr/local/share/vosk-model-en  # Path to vosk model

# Podcast Generation
ENABLE_PODCAST=true
PODCAST_VOICE=alloy    # Options: alloy, echo, fable, onyx, nova, shimmer

# Feature Flags
ALLOW_DELETE=true
ALLOW_MULTIPLE_NOTES_OF_SAME_TYPE=true
```

## 🔧 Development

### Running Tests

```bash
go test -v ./...
```

### Building

```bash
go build -o notex .
```

### Code Quality

```bash
# Format
go fmt ./...

# Lint
golangci-lint run

# Vet
go vet ./...
```
