import { useId } from 'react';
import { Badge, Screen, TopBar } from '../components/ui';
import { rankTypes } from '../logic/steps';
import { navigate } from '../router';
import { useCurrentHandle, useGrade, type SessionHandle } from '../state/hooks';
import { S } from '../strings';

// 과외 탭(#/tutor, 사용자 결정 2026-12-08). 서버를 부르지 않고 이 기기에 있는 지금 기록만 쓴다.
// - 틀린 문항 다시 풀기: 채점한 지금 기록의 틀린 문항 번호만 보여 준다. 정답, 넣은 답, 점수는 적지 않는다.
// - 선생님 찾기: 보호자 동의를 받기 전에는 열지 않는다. 지금은 "준비 중" 안내뿐이고 누를 곳이 없다.
// 실마리(힌트) 기능은 문제 원문이 앱에 없어서 두지 않는다.

/** 채점한 지금 기록의 틀린 문항. 다시 풀기는 먼저 고칠 단원(계단 1순위)의 다시 풀기 화면으로 간다. */
function GradedWrong({ h }: { h: SessionHandle }) {
  const grade = useGrade(h);
  if (!grade) return null;
  const nos = grade.wrong.map((it) => it.no);
  if (nos.length === 0) {
    return (
      <p className="mt2" data-testid="tutor-none">
        {S.tutor.retryNone}
      </p>
    );
  }
  // 다시 풀기 화면은 단원 하나를 고른 주소(#/retry/단원)라서 먼저 고칠 단원으로 간다. 유형 분류 전이면 그 주소가 계단 자리로 돌려보낸다(App.tsx).
  const first = rankTypes(h.exam, grade).find((s) => s.retryNos.length > 0) ?? null;
  const target = first ? `/retry/${encodeURIComponent(first.typeId)}` : '/steps';
  return (
    <>
      <ul className="nos mt3" aria-label={S.tutor.retryList} data-testid="tutor-wrong">
        {nos.map((no) => (
          <li key={no} className="nos__cell">
            {S.tutor.retryNo(no)}
          </li>
        ))}
      </ul>
      <p className="mt4">
        <button type="button" className="btn btn--secondary" data-testid="tutor-retry" onClick={() => navigate(target)}>
          {S.tutor.retryBtn}
        </button>
      </p>
    </>
  );
}

function RetrySection() {
  const current = useCurrentHandle();
  const graded = current !== null && current.session.gradedAt !== null;
  return graded ? (
    <GradedWrong h={current} />
  ) : (
    <>
      <p className="mt2" data-testid="tutor-empty">
        {S.tutor.retryEmpty}
      </p>
      <p className="mt4">
        <button type="button" className="btn btn--secondary" data-testid="tutor-home" onClick={() => navigate('/')}>
          {S.tutor.retryHome}
        </button>
      </p>
    </>
  );
}

export function Tutor() {
  const retryId = useId();
  const teacherId = useId();
  return (
    <Screen top={<TopBar title={S.tutor.title} />} tabs="tutor">
      <section className="tsec" aria-labelledby={retryId} data-testid="tutor-retry-section">
        <h2 className="tsec__title" id={retryId}>
          {S.tutor.retryTitle}
        </h2>
        <RetrySection />
      </section>
      <section className="tsec mt6" aria-labelledby={teacherId} data-testid="tutor-teacher">
        <h2 className="tsec__title" id={teacherId}>
          <span>{S.tutor.teacherTitle}</span> <Badge>{S.tutor.pending}</Badge>
        </h2>
        <p className="mt2">{S.tutor.teacherBody}</p>
      </section>
    </Screen>
  );
}
