import { useLayoutEffect, useRef, useState } from 'react';
import { CorrectionNotice } from '../components/CorrectionNotice';
import { ScoreBar } from '../components/ScoreBar';
import { Badge, BottomSheet, Chip, IconInfo, Message, Screen, TopBar } from '../components/ui';
import { examShiftKey } from '../exams/merge';
import { typesReadyOf } from '../exams/validate';
import { cutView, gradeKeys, type CutView } from '../logic/cuts';
import { analyze, type Grade } from '../logic/scoring';
import { selectSteps } from '../logic/steps';
import { actualLine, anatomySentences, asOfLine, cutNote, luckLine, noCutsText, typesPendingText } from '../logic/text';
import { href, navigate } from '../router';
import type { SessionHandle } from '../state/hooks';
import { acknowledgeCorrection, correctionNotice, correctionOf, isMarkedAfterGrading, setTargetGrade } from '../state/session';
import { S } from '../strings';
import { markUiChanged } from '../tapGuard';

// (8) 점수 해부 화면. 이 앱의 핵심 화면이다.
// 주 숫자는 실제 점수 하나뿐이다. 추정값에는 "추정" 배지와 "약"을 붙인다.

/**
 * 등급컷 출처 시트의 내용: 예시 값인지, 출처, 기준, 설명(작업 지시서 3의 4-4).
 * 배지를 눌러야 열리는 시트라서, 단위 테스트가 서버 그리기로 글자를 볼 수 있게 따로 내보낸다.
 */
export function CutSource({ cv, isSample }: { cv: CutView; isSample: boolean }) {
  return (
    <div className="stack gap2" data-testid="cut-source">
      {isSample ? <p>{S.anatomy.sourceSample}</p> : null}
      <p>{S.anatomy.source(cv.source)}</p>
      <p>{asOfLine(cv.asOf)}</p>
      <p className="sub">{cutNote(cv)}</p>
    </div>
  );
}

export function Anatomy({ h, grade }: { h: SessionHandle; grade: Grade }) {
  const { exam, session } = h;
  const [sourceOpen, setSourceOpen] = useState(false);
  const an = analyze(exam, grade);
  // 유형 분류 전(typesReady false)에는 계단을 셈하지 않고, 계단으로 가는 버튼 자리에 안내를 둔다(작업 지시서 3의 4-3).
  const typesReady = typesReadyOf(exam);
  const steps = typesReady ? selectSteps(exam, grade) : [];
  const keys = gradeKeys(exam);
  const cv = cutView(exam, an, session.targetGrade);
  const sentences = anatomySentences(an);
  const unmarkedCauses = an.wrongCount - an.causeMarkedCount;
  const causesHref = href(h.path('/causes'));
  const badgeText = cv?.confirmed ? S.common.confirmed : S.common.estimate;
  const line1 = cv ? actualLine(cv, an.actual) : null;
  const line2 = cv ? luckLine(cv, an.luckAverageRounded) : null;
  // 정답 정정 알림(작업 지시서 3의 4-6). 점수 화면과 같은 알림이다. 예시 결과에는 보여 주지 않는다.
  const notice = h.isDemo ? null : correctionNotice(correctionOf(session, exam, grade));

  // 목표 등급을 고르면 등급컷 상자의 첫 줄이 보이게 한다(작업 지시서 3-1의 3-4). 이미 보이면 움직이지 않고 초점도 옮기지 않는다.
  // 스크롤로 내용의 자리가 옮겨 가면 화면이 바뀐 것으로 보고, 등급을 고른 자리를 이어 누른 것이 옮겨 온 요소에 닿지 않게 막는다.
  const firstLineRef = useRef<HTMLParagraphElement>(null);
  const shownGrade = useRef(session.targetGrade);
  useLayoutEffect(() => {
    if (shownGrade.current === session.targetGrade) return;
    shownGrade.current = session.targetGrade;
    const el = firstLineRef.current;
    const body = el?.closest('.body');
    if (!el || !body) return;
    const r = el.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    if (r.top >= b.top && r.bottom <= b.bottom) return;
    markUiChanged();
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [session.targetGrade]);

  return (
    <Screen
      top={<TopBar back={h.isDemo ? '/' : '/score'} title={S.anatomy.top} />}
      tabs="analysis"
      // 알림이 닫히면 아래 내용이 위로 올라오므로, 같은 자리를 연달아 누른 것이 올라온 요소에 닿지 않게 한다.
      guardKey={notice ? 'correction' : 'plain'}
      // 넘겨받은 새 판으로 정정 알림, 등급컷, 계단 버튼이 생기면 내용의 자리가 옮겨 간다. 그때는 마지막 누름과 상관없이 잠깐 막는다(별도 검토 A3).
      shiftKey={examShiftKey(exam)}
      layer={
        sourceOpen && cv ? (
          <BottomSheet title={S.anatomy.sourceTitle} onClose={() => setSourceOpen(false)}>
            <CutSource cv={cv} isSample={exam.isSample} />
          </BottomSheet>
        ) : null
      }
      actions={
        typesReady ? (
          <button type="button" className="btn btn--primary" data-testid="to-steps" onClick={() => navigate(h.path('/steps'))}>
            {S.anatomy.toSteps(steps.length)}
          </button>
        ) : (
          <Message plain testId="steps-pending">
            {typesPendingText(exam)}
          </Message>
        )
      }
    >
      {notice ? <CorrectionNotice notice={notice} onAck={() => h.update((s) => acknowledgeCorrection(s, exam))} /> : null}
      {/* 검산 노트의 모눈 종이 상자(시안의 calc-paper). 받은 점수, 맞힌 수, 100점 막대와 범례를 담는다.
          모눈은 .paper::before 로 깐다. 상자에 background-image 를 주면 e2e/audit.ts 가 그 위 글자를 무늬 바탕 글자로 센다.
          상자가 더한 높이는 아래 표시 행의 위 틈과 등급컷 상자의 위 틈에서 덜어 내어, 맨 위에서 1등급 칩 자리가 내려가지 않게 한다
          (HeldDoubleTapTests.testAnatomySameSpotSpacedDoubleTaps, FastTapTests.testAnatomyRepeatTapAfterScrollIsDiscarded). */}
      <div className="paper">
        <div className="inline">
          <p className="sub">{exam.title}</p>
          {exam.isSample ? <Badge>{S.common.sample}</Badge> : null}
          {/* 만점은 받은 점수보다 먼저 읽히게 시험 이름 줄에 둔다(작업 지시서 8 고침 3의 1-3). 받은 점수 글자("78점")는 쪼개지 않는다. */}
          <span className="sub" data-testid="full-mark">
            {S.anatomy.fullMark(an.total)}
          </span>
        </div>
        <p className="hero hero--sum fig mt2" data-testid="actual">
          {S.common.points(an.actual)}
        </p>
        <p className="mt2">{S.common.correctOf(an.itemCount, an.correctCount)}</p>

        <div className="mt4">
          <ScoreBar an={an} />
          {/* 막대의 네 조각을 같은 무늬와 색으로 늘 모두 적는다(0점인 조각도 줄을 남긴다). 점수는 적지 않는다.
              막대의 설명 라벨이 값이 있는 조각의 이름과 점수를 읽어 주고 아래 표시 행과 문장이 나머지를 전하므로, 화면 낭독기에서는 뺀다. */}
          <ul className="seg-legend" aria-hidden="true" data-testid="seg-legend">
            {(
              [
                ['solid', S.anatomy.legend.plain],
                ['hatch', S.anatomy.legend.guess],
                ['outline', S.anatomy.legend.slip],
                ['dashed', S.anatomy.legend.rest],
              ] as const
            ).map(([kind, name]) => (
              <li key={kind} className="seg-legend__item">
                <span className={`swatch swatch--sm seg--${kind}`} />
                <span className="sub">{name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="paper-rows" data-testid="rows">
        {an.guessCorrectPoints > 0 ? (
          <div className="arow" data-testid="row-guess">
            <span className="swatch seg--hatch" aria-hidden="true" />
            <span>{S.anatomy.rowGuess}</span>
            <span className="num fig">{S.common.points(an.guessCorrectPoints)}</span>
            <span className="sub arow__sub">{S.anatomy.rowGuessSub(an.actual)}</span>
          </div>
        ) : an.hasGuessMark ? (
          <p className="arow arow--text" data-testid="row-guess-none">
            {an.allCorrectGuessCount > 0 ? S.anatomy.rowGuessNoneAllCorrect : S.anatomy.rowGuessNone}
          </p>
        ) : (
          <p className="arow arow--text" data-testid="row-guess-empty">
            {/* 원인을 표시한 행이 아래에 있으면 "나눠 볼 것이 없어요"라고 하지 않고 찍음 표시가 없다는 사실만 적는다. */}
            {/* 찍음 표시가 모두 정답 처리 문항에만 있으면 표시가 없다고 하지 않고, 그 문항을 따로 나누지 않았다고 적는다(작업 지시서 3의 4-2). */}
            {an.allCorrectGuessCount > 0
              ? S.anatomy.emptyGuessAllCorrect(an.actual)
              : an.causeMarkedCount > 0
                ? S.anatomy.emptyGuessOnly(an.actual)
                : an.hasAnyMark
                  ? S.anatomy.emptyGuess(an.actual)
                  : S.anatomy.emptyMarks(an.actual)}
          </p>
        )}

        {an.wrongCount === 0 ? null : an.causeMarkedCount === 0 ? (
          <div className="arow arow--text" data-testid="row-slip-empty">
            <p>{S.anatomy.causesUnmarked}</p>
            <a className="btn btn--text btn--left link" href={causesHref}>
              {S.anatomy.toCauses}
            </a>
          </div>
        ) : an.slipPoints > 0 ? (
          <div className="arow" data-testid="row-slip">
            <span className="swatch seg--outline" aria-hidden="true" />
            <span>{S.anatomy.rowSlip}</span>
            <span className="num fig">{S.common.points(an.slipPoints)}</span>
            <span className="sub arow__sub">{S.anatomy.rowSlipSub(an.actual)}</span>
          </div>
        ) : (
          <p className="arow arow--text" data-testid="row-slip-none">
            {S.anatomy.rowSlipNone}
          </p>
        )}
        {an.causeMarkedCount > 0 && unmarkedCauses > 0 ? (
          <div className="arow arow--text" data-testid="row-causes-partly">
            <p className="sub">{S.anatomy.causesPartly(unmarkedCauses)}</p>
            <a className="btn btn--text btn--left link" href={causesHref}>
              {S.anatomy.toCauses}
            </a>
          </div>
        ) : null}
      </div>

      {sentences.length > 0 ? (
        <p className="mt3" data-testid="sentence">
          {sentences.join(' ')}
        </p>
      ) : null}
      {isMarkedAfterGrading(session) ? (
        <p className="cap mt2" data-testid="after-grading-note">
          {S.common.afterGradingNote}
        </p>
      ) : null}
      {session.answersEditedAfterGrading.length > 0 ? (
        <p className="cap mt2" data-testid="edited-note">
          {S.common.editedAfterGrading(session.answersEditedAfterGrading)}
        </p>
      ) : null}

      <section className="box mt4" aria-label={S.anatomy.cutBoxLabel} data-testid="cutbox">
        {keys.length === 0 ? (
          <p data-testid="no-cuts">{noCutsText(exam)}</p>
        ) : (
          <>
            <p className={cv ? 'sub' : undefined} id="target-q">
              {cv ? S.anatomy.targetLabel : S.anatomy.targetQ}
            </p>
            <div className="chips mt2" role="radiogroup" aria-labelledby="target-q">
              {keys.map((g) => (
                <Chip key={g} testId={`grade-${g}`} checked={session.targetGrade === g} onSelect={() => h.update((s) => setTargetGrade(s, g))}>
                  {S.anatomy.gradeChip(g)}
                </Chip>
              ))}
            </div>
            {cv && line1 ? (
              <div className="mt3" aria-live="polite">
                <div className="cut-head">
                  <p data-testid="cut-title">
                    {S.anatomy.cutTitle(cv.grade, cv.lo, cv.hi)}
                  </p>
                  <button
                    type="button"
                    className="badge-btn"
                    data-testid="cut-badge"
                    aria-label={S.anatomy.cutBadgeLabel(badgeText)}
                    onClick={() => setSourceOpen(true)}
                  >
                    <span className="badge">
                      {badgeText}
                      <IconInfo />
                    </span>
                  </button>
                </div>
                {/* 첫 줄은 고치기 전처럼 앞 조각("실제 78점 기준")과 뒤 조각("3~7점 남았어요")을 줄바꿈 없는 덩어리로 둔다.
                    한 글자 조각으로 바꾸면(조각 안을 U+00A0 로 묶음) 아이폰 화면 테스트가 보통 빈칸으로 찾는 글자와 달라져서 그대로 둔다
                    (작업 지시서 3-1의 3-2, 결정기록 7.2). */}
                <p className="num" data-testid="cut-actual" ref={firstLineRef}>
                  {line1.lead.map((part, i) => (
                    <span key={part}>
                      {i > 0 ? ' ' : ''}
                      <span className="nowrap">{part}</span>
                    </span>
                  ))}
                </p>
                {line1.rest ? <p className="mt2">{line1.rest}</p> : null}
                {line2 ? (
                  <div className="mt3">
                    <p data-testid="cut-luck">
                      {line2} <Badge>{S.common.estimate}</Badge>
                    </p>
                    <details>
                      <summary>{S.anatomy.luckSummary(an.luckAverageRounded)}</summary>
                      <p className="sub" data-testid="luck-detail">
                        {S.anatomy.luckDetail(an.actual, an.allCorrectGuessCount > 0)}
                      </p>
                    </details>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </section>

      <p className="mt4">
        {h.isDemo ? (
          <button type="button" className="btn btn--text btn--left" onClick={() => navigate('/exams')}>
            {S.anatomy.pickExam}
          </button>
        ) : (
          <button type="button" className="btn btn--text btn--left" onClick={() => navigate('/review')}>
            {S.anatomy.fix}
          </button>
        )}
      </p>
    </Screen>
  );
}
