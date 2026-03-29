# ArmyNotebook API 문서

## 개요

ArmyNotebook은 인증 방식에 따라 3개의 API 경로를 제공합니다.

| 방식 | 접두사 | 인증 | 용도 |
|---|---|---|---|
| 내부 API | `/api` | JWT Token | 웹 프런트엔드 |
| 외부 API | `/api/v1` | HashID | 외부 Skill 호출 |
| 공개 페이지 | `/public` | 없음 | 공개 노트북 |

## 외부 API (`/api/v1`) - HashID 인증

`hash_id`는 다음 두 가지 방식으로 전달할 수 있습니다.

```bash
GET /api/v1/notebooks?hash_id=abc123
GET /api/v1/notebooks
Headers: X-Hash-ID: abc123
```

### HashID 규칙

- 길이: 8~16자
- 형식: Base62 인코딩
- 문자 집합: `0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz`
- 획득 방법: 로그인 후 `/api/auth/me`에서 `hash_id` 확인

### 주요 엔드포인트

#### 노트북

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/v1/notebooks` | 노트북 목록 조회 |
| GET | `/api/v1/notebooks/stats` | 통계 포함 노트북 목록 조회 |
| POST | `/api/v1/notebooks` | 노트북 생성 |
| GET | `/api/v1/notebooks/:id` | 노트북 상세 조회 |
| PUT | `/api/v1/notebooks/:id` | 노트북 수정 |
| DELETE | `/api/v1/notebooks/:id` | 노트북 삭제 |
| GET | `/api/v1/notebooks/:id/overview` | 요약과 질문이 포함된 개요 조회 |

#### 자료

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/v1/notebooks/:id/sources` | 노트북의 모든 자료 조회 |
| GET | `/api/v1/notebooks/:id/sources/:sourceId` | 특정 자료 조회 |
| POST | `/api/v1/notebooks/:id/sources` | 자료 추가 |
| DELETE | `/api/v1/notebooks/:id/sources/:sourceId` | 특정 자료 삭제 |

#### 노트

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/v1/notebooks/:id/notes` | 노트 목록 조회 |
| POST | `/api/v1/notebooks/:id/notes` | 노트 생성 |
| DELETE | `/api/v1/notebooks/:id/notes/:noteId` | 특정 노트 삭제 |

#### 변환

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/v1/notebooks/:id/transform` | 문서 변환 실행(요약, FAQ 등) |

#### 대화

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/v1/notebooks/:id/chat` | 빠른 대화(세션 자동 생성) |
| GET | `/api/v1/notebooks/:id/chat/sessions` | 대화 세션 목록 조회 |
| POST | `/api/v1/notebooks/:id/chat/sessions` | 새 대화 세션 생성 |
| GET | `/api/v1/notebooks/:id/chat/sessions/:sessionId` | 특정 세션 조회 |
| DELETE | `/api/v1/notebooks/:id/chat/sessions/:sessionId` | 세션 삭제 |
| POST | `/api/v1/notebooks/:id/chat/sessions/:sessionId/messages` | 메시지 전송 |

#### 파일 업로드

| 메서드 | 경로 | 설명 |
|---|---|---|
| POST | `/api/v1/upload` | 파일 업로드 |

## 사용 예시

```bash
# JWT 로그인 후 hash_id 조회
curl -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{"id":"admin","password":"dlsrhdwlsmd"}'
curl -H "Authorization: Bearer <JWT_TOKEN>" http://localhost:8080/api/auth/me

# 노트북 목록 조회
curl "http://localhost:8080/api/v1/notebooks?hash_id=abc123XYZ"

# 노트북 생성
curl -X POST -H "X-Hash-ID: abc123XYZ" -H "Content-Type: application/json" \
  -d '{"name":"내 노트북","description":"테스트용 노트북"}' \
  http://localhost:8080/api/v1/notebooks
```

## 오류 응답

```json
{ "error": "오류 설명" }
```

### 일반 오류

| 상태 코드 | 설명 |
|---|---|
| 400 | 요청 파라미터 오류 |
| 401 | `hash_id`가 없거나 유효하지 않음 |
| 404 | 리소스를 찾을 수 없음 |
| 500 | 서버 내부 오류 |

## HashID 생성 방식

HashID는 Base62 인코딩을 사용합니다.

1. 밀리초 단위 타임스탬프
2. 24비트 난수

특징:
- 예측하기 어려움
- 전역적으로 고유함
- URL 친화적

## 보안 안내

1. HashID는 비밀번호가 아니라 공개 API 접근용 토큰입니다.
2. 외부에 노출하지 마세요.
3. 유출 시 사용자 재등록으로 새 HashID를 발급받을 수 있습니다.
4. 모든 API 호출은 감사 로그에 기록됩니다.
