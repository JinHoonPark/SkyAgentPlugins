# date-fns 번들 고지

- `date-fns.js`는 date-fns 4.1.0(MIT)의 `format`과 `ko` 로캘만 `npm run vendor:date-fns`(esbuild)로 묶은 번들이다. 런타임 의존성 설치(build) 없이 플러그인을 바로 로딩하기 위해 저장소에 포함한다.
- 라이선스 사본은 `LICENSE-DATE-FNS`에 있다.

# A2UI Express 번들 고지

`a2ui-express.js`는 `npm run vendor:a2ui-express`로 생성한다. 아래 라이브러리의 Express 컴파일 경로를 포함하며, 컴파일에 쓰이지 않는 모듈은 빌드에서 대체한다.

- @a2ui/agent 0.2.1, Google, Apache-2.0 — `LICENSE-A2UI-AGENT`
- @a2ui/web_core 0.16.1, Google, Apache-2.0 — `LICENSE-A2UI-WEB-CORE`
- antlr4ng 3.0.16, BSD-3-Clause — `LICENSE-ANTLR4NG`
- Zod 3.25.76, Colin McDonnell, MIT — `LICENSE-ZOD`
