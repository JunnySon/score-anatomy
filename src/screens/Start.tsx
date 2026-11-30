import { useMemo } from 'react';
import { BrandMark, STEP_GLYPHS } from '../components/glyphs';
import { ScoreBar } from '../components/ScoreBar';
import { Badge, Screen } from '../components/ui';
import { findBundledExam, SAMPLE_EXAM_ID } from '../exams';
import { typesReadyOf } from '../exams/validate';
import { exampleResponses } from '../logic/example';
import { analyze, gradeExam } from '../logic/scoring';
import { selectSteps } from '../logic/steps';
import { typesPendingText } from '../logic/text';
import { platform } from '#platform';
import { navigate } from '../router';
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
  const openSample = () => {
    demoStore.reset();
    navigate('/demo/anatomy');
  };
  return (
    <Screen
      tabs="current"
      // 넘겨받은 새 자료로 "이어서 보기"가 생기거나 없어지면 "예시 결과 보기"의 폭과 자리가 바뀐다. 학생이 누르지 않았어도 잠깐 막아
      // 바뀌기 전 자리를 누른 것이 다른 버튼에 닿지 않게 한다(별도 검토 2차 W7).
      shiftKey={resumeTo ? 'resume' : 'none'}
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
      </div>
      <p className="mt2">{S.start.lead}</p>
      {/* 쓰는 법의 네 걸음 요약(작업 지시서 8 고침 3의 1-5). 누르는 곳이 아니라 차례를 보여 주는 그림과 이름이다. */}
      {/* 목록 표시(점이나 번호)가 없는 목록을 WebKit 은 목록으로 알리지 않아서 role="list" 를 적는다. */}
      <ol className="steps4 mt6" role="list" aria-label={S.guide.stepsLabel} data-testid="start-steps">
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
      {preview ? (
        <section className="card mt6" aria-labelledby="preview-title" data-testid="preview">
          <div className="inline">
            <h2 className="title" id="preview-title">
              {S.start.previewTitle}
            </h2>
            <Badge>{S.common.sample}</Badge>
          </div>
          <p className="num fig mt2">{S.common.points(preview.an.actual)}</p>
          <p className="sub">{S.common.correctOf(preview.an.itemCount, preview.an.correctCount)}</p>
          <div className="mt3">
            <ScoreBar an={preview.an} mini />
          </div>
          <p className="sub mt3">{preview.stepsLine}</p>
        </section>
      ) : null}
      <p className="cap mt4">{platform.appText?.privacy ?? S.start.privacy}</p>
    </Screen>
  );
}
