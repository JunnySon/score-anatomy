import { useId } from 'react';
import { Badge, Screen, TopBar } from '../components/ui';
import { typesReadyOf } from '../exams/validate';
import { rankTypes } from '../logic/steps';
import { navigate } from '../router';
import { useCurrentHandle, useGrade, type SessionHandle } from '../state/hooks';
import { S } from '../strings';

// 과외 탭(#/tutor, 사용자 결정 2026-12-08). 서버를 부르지 않고 이 기기에 있는 지금 기록만 쓴다.
// - 틀린 문항 다시 풀기: 채점한 지금 기록의 틀린 문항 번호만 단원별로 보여 준다. 정답, 넣은 답, 점수는 적지 않는다.
// - 선생님 찾기: 보호자 동의를 받기 전에는 열지 않는다. 지금은 "준비 중" 안내뿐이고 누를 곳이 없다.
// 실마리(힌트) 기능은 문제 원문이 앱에 없어서 두지 않는다.

/** 번호 칸 목록. 번호만 적고 누르는 곳이 아니다. */
function NoCells({ nos, label }: { nos: number[]; label: string }) {
  return (
    <ul className="nos mt2" aria-label={label}>
      {nos.map((no) => (
        <li key={no} className="nos__cell">
          {S.tutor.retryNo(no)}
        </li>
      ))}
    </ul>
  );
}

/**
 * 채점한 지금 기록의 틀린 문항을 단원(유형)별로 묶는다. 다시 풀기 화면(#/retry/단원)은 단원 하나의 다시 볼 문항만 풀기 때문에,
 * 단원마다 그 단원의 틀린 문항과 그 단원으로 가는 다시 풀기 버튼을 둔다. 차례는 계단(먼저 고칠 순서)과 같다.
 * 다시 볼 문항에는 찍었다고 표시하고 맞힌 문항도 들어가서(logic/steps.ts 의 retryNos) 그 번호를 버튼 위에 미리 적는다.
 * 유형 분류 전에는 단원이 없어서 번호만 한 목록으로 보여 주고 다시 풀기 버튼을 두지 않는다. 단위 테스트가 그 판으로 그려 보게 내보낸다.
 */
export function GradedWrong({ h }: { h: SessionHandle }) {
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
  const ready = typesReadyOf(h.exam);
  const units = ready ? rankTypes(h.exam, grade).filter((s) => s.wrongItems.length > 0) : [];
  const grouped = new Set(units.flatMap((s) => s.wrongItems.map((it) => it.no)));
  // 배점이 0 이라 계단에 들지 않은 틀린 문항처럼 어느 단원에도 묶이지 않은 번호는 버튼 없이 따로 적는다.
  const rest = nos.filter((no) => !grouped.has(no));
  return (
    <div data-testid="tutor-wrong">
      {units.map((u) => (
        <div key={u.typeId} className="tunit mt3" data-testid="tutor-unit" data-type={u.typeId}>
          <h3 className="tunit__name">{u.name}</h3>
          <NoCells nos={u.wrongItems.map((it) => it.no).sort((a, b) => a - b)} label={S.tutor.retryUnitList(u.name)} />
          {u.guessCorrectItems.length > 0 && (
            <p className="sub mt2">{S.tutor.retryGuess(u.guessCorrectItems.map((it) => it.no).sort((a, b) => a - b))}</p>
          )}
          <p className="mt3">
            <button
              type="button"
              className="btn btn--secondary"
              data-testid="tutor-retry"
              data-type={u.typeId}
              onClick={() => navigate(`/retry/${encodeURIComponent(u.typeId)}`)}
            >
              {S.tutor.retryUnitBtn(u.name)}
            </button>
          </p>
        </div>
      ))}
      {rest.length > 0 && (
        <div className="mt3">
          <NoCells nos={rest} label={S.tutor.retryList} />
          {!ready && <p className="sub mt2">{S.tutor.retryTypesPending}</p>}
        </div>
      )}
    </div>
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
