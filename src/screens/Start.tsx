import { useMemo } from 'react';
import { BrandMark, STEP_GLYPHS } from '../components/glyphs';
import { useHowTo } from '../components/HowTo';
import { ScoreBar } from '../components/ScoreBar';
import { Badge, Screen } from '../components/ui';
import { findBundledExam, SAMPLE_EXAM_ID } from '../exams';
import { typesReadyOf } from '../exams/validate';
import { exampleResponses } from '../logic/example';
import { analyze, gradeExam } from '../logic/scoring';
import { selectSteps } from '../logic/steps';
import { typesPendingText } from '../logic/text';
import { platform } from '#platform';
import { navigate, settingsPath } from '../router';
import { demoStore } from '../state/demo';
import { S } from '../strings';
import type { Exam } from '../types';

// (1) 시작 화면.

/**
 * 결과 미리보기(예시 시험에 검산 예시를 넣은 결과). 그릴 수 없으면 null.
 * 먼저 고칠 것은 유형 이름으로 적는데, 유형 분류 전(typesReady false)이면 이름 대신 안내를 적는다(작업 지시서 3의 4-3).
 */
export function startPreview(exam: Exam | null) {
  if (!exam || !exam.answerReleased) return null;
  try {
    const grade = gradeExam(exam, exampleResponses(exam));
    const stepsLine = typesReadyOf(exam) ? S.start.previewSteps(selectSteps(exam, grade).map((s) => s.name)) : typesPendingText(exam);
    return { exam, an: analyze(exam, grade), stepsLine };
  } catch {
    return null;
  }
}

/** 시작 화면의 미리보기는 묶음 안 예시 시험으로만 그린다(넘겨받은 자료로 검산 예시가 바뀌지 않게, 작업 지시서 3의 5부). */
function usePreview() {
  return useMemo(() => startPreview(findBundledExam(SAMPLE_EXAM_ID)), []);
}

export function Start({ resumeTo, onResume }: { resumeTo: string | null; onResume?: () => void }) {
  const preview = usePreview();
  const howTo = useHowTo();
  const openSample = () => {
    demoStore.reset();
    navigate('/demo/anatomy');
  };
  return (
    <Screen
      tabs="current"
      bodyClass="body--fit"
      // 넘겨받은 새 자료로 "이어서 보기"가 생기거나 없어지면 "예시 결과 보기"의 폭과 자리가 바뀐다. 학생이 누르지 않았어도 잠깐 막아
      // 바뀌기 전 자리를 누른 것이 다른 버튼에 닿지 않게 한다(별도 검토 2차 W7).
      shiftKey={resumeTo ? 'resume' : 'none'}
      // 쓰는 법 바텀시트(작업 지시서 8 고침 3의 1-5). 누를 때만 열고, 처음 켰을 때 저절로 띄우지 않는다.
      layer={howTo.sheet}
      actions={
        <>
          <div className="actions__row">
            {preview ? (
              <button type="button" className="btn btn--text grow" onClick={openSample}>
                {S.start.sampleResult}
              </button>
            ) : null}
            {resumeTo ? (
              <button
                type="button"
                className="btn btn--secondary grow"
                onClick={() => {
                  onResume?.();
                  navigate(resumeTo);
                }}
              >
                {S.start.resume}
              </button>
            ) : null}
          </div>
          <button type="button" className="btn btn--primary" onClick={() => navigate('/exams')}>
            {S.start.pick}
          </button>
        </>
      }
    >
      <div className="brand">
        <BrandMark />
        <h1 className="title brand__name">{S.appName}</h1>
        {/* 설정으로 가는 버튼(작업 지시서 8 고침 3의 1-5 1번). 이름 줄의 오른쪽 끝에 둔다. */}
        <button type="button" className="btn btn--text brand__end" data-testid="start-settings" onClick={() => navigate(settingsPath('start'))}>
          {S.settings.title}
        </button>
      </div>
      <p className="mt2">{S.start.lead}</p>
      {/* 주인공 카드 하나: 쓰는 법의 네 걸음과 결과 미리보기. 화면에 남는 높이는 이 카드가 채운다(docs/디자인_기준.md 4장). */}
      <div className="card start-hero mt4">
        <div className="start-hero__steps">
          {/* 쓰는 법의 네 걸음 요약(작업 지시서 8 고침 3의 1-5). 누르는 곳이 아니라 차례를 보여 주는 그림과 이름이다. */}
          {/* 목록 표시(점이나 번호)가 없는 목록을 WebKit 은 목록으로 알리지 않아서 role="list" 를 적는다. */}
          <ol className="steps4" role="list" aria-label={S.guide.stepsLabel} data-testid="start-steps">
            {S.guide.steps.map((name, i) => {
              const Glyph = STEP_GLYPHS[i]!;
              return (
                <li key={name} className="steps4__item">
                  <span className="steps4__tile">
                    <Glyph />
                  </span>
                  <span className="steps4__label">{name}</span>
                </li>
              );
            })}
          </ol>
          {/* 쓰는 법을 여는 버튼. 네 걸음 목록 밖에 둔다(목록 안에는 누르는 것이 없다). */}
          <div className="steps4__more">
            <button type="button" className="btn btn--text" data-testid="start-howto" onClick={howTo.open}>
              {S.guide.open}
            </button>
          </div>
        </div>
        {preview ? (
          <section className="start-hero__preview" aria-labelledby="preview-title" data-testid="preview">
            <div className="inline">
              <h2 className="group" id="preview-title">
                {S.start.previewTitle}
              </h2>
              <Badge>{S.common.sample}</Badge>
            </div>
            <p className="num fig mt2">
              <span className="hero">{S.common.points(preview.an.actual)}</span>
            </p>
            <p className="sub">{S.common.correctOf(preview.an.itemCount, preview.an.correctCount)}</p>
            <div className="mt3">
              <ScoreBar an={preview.an} mini />
            </div>
            <p className="sub mt3">{preview.stepsLine}</p>
          </section>
        ) : null}
      </div>
      <p className="cap mt4">{platform.appText?.privacy ?? S.start.privacy}</p>
    </Screen>
  );
}
