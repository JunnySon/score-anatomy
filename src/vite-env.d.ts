/// <reference types="vite/client" />

declare module '#font';

/**
 * 사용성 테스트 도구(진행자용 화면, 입력 방식 전환, 측정 기록)를 쓰는 빌드인지. 빌드할 때 상수로 바뀐다(vite.config.ts).
 * 앱 배포용 묶음에서만 false다.
 */
declare const __SA_TOOLS__: boolean;

/**
 * 이 웹 묶음의 버전(package.json 의 version). 빌드할 때 글자로 바뀐다(vite.config.ts). 설정 화면만 쓴다.
 * e2e 가 Node 에서 바로 가져오는 모듈(strings.ts, types.ts, logic/example.ts)에서는 쓰지 않는다(그곳에서는 바뀌지 않는다).
 */
declare const __SA_VERSION__: string;
