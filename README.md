# FREAKchive — 웹 배포 가이드 (Vercel)

로그인 없이 누구나 접속해서 단어를 만들고 아카이브할 수 있는 버전이야.
Gemini API 키는 코드에 들어 있지 않아. 서버(Vercel) 환경변수에만 넣어.

## 폴더 구조
- `public/index.html` — 사이트 화면
- `api/interpret.js` — Gemini로 과잉해석 (키는 여기서만 사용)
- `api/words.js` — 아카이브 불러오기/저장 (처음 실행 시 더미 단어 54개 자동 등록)
- `api/view.js` — 조회수 +1
- `lib/prompt.txt` — 과잉해석 프롬프트 (여기만 고치면 해석 스타일이 바뀜)
- `lib/seed.json` — 더미 단어

## 배포 순서
1. **GitHub에 올리기**: 새 저장소를 만들고 이 폴더 안의 파일을 전부 업로드.
2. **Vercel**(vercel.com)에 GitHub로 로그인 → Add New → Project → 그 저장소 Import → Deploy.
3. **저장소(DB) 연결**: 프로젝트 → Storage → Marketplace에서 **Upstash (Redis)** 선택 → 무료 플랜으로 생성 → 이 프로젝트에 Connect.
   (환경변수 `KV_REST_API_URL`, `KV_REST_API_TOKEN`이 자동으로 들어가.)
4. **Gemini 키 넣기**: 프로젝트 → Settings → Environment Variables
   - `GEMINI_API_KEY` = AI Studio에서 받은 키
   - (선택) `GEMINI_MODEL` = 쓸 모델 이름. 비워두면 `gemini-3.6-flash`
   - (선택) `ARCHIVE_SECRET` = 아무 긴 문자열. 비워두면 API 키로 대신 서명함
5. **다시 배포**: Deployments → 맨 위 배포의 ⋯ → Redeploy. 끝.

## 들어 있는 안전장치
- 해석 요청: IP당 10분에 20번까지 (API 비용 보호)
- 아카이브: AI가 실제로 만든 결과만 저장됨 (서버 서명 확인). 아무 글이나 저장할 수 없음
- 조회수: 서버에서 원자적으로 +1, 없는 단어엔 안 올라감

## 문제가 생기면
- 해석이 안 되면 Vercel → 프로젝트 → Logs에서 `gemini` 로그를 봐.
  - `401 ACCESS_TOKEN_TYPE_UNSUPPORTED`: AQ.로 시작하는 키에서 생기는 알려진 문제. AI Studio에서 키를 새로 만들어 보거나, 결제(billing)가 켜진 프로젝트에서 발급.
  - `404`: 모델 이름이 틀림 → `GEMINI_MODEL`을 AI Studio에 보이는 모델 이름으로 바꾸고 Redeploy.
- 더미 단어를 다시 넣고 싶으면 Upstash 콘솔에서 `seeded`, `words`, `views` 키를 지우면 다음 접속 때 다시 들어가.
