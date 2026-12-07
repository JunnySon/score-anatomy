import { useId, useState, useSyncExternalStore } from 'react';
import { platform } from '#platform';
import { useHowTo } from '../components/HowTo';
import { useLayerOpener } from '../components/opener';
import { ConfirmDialog, LiveRegion, Screen, TopBar } from '../components/ui';
import { useCatalog } from '../exams';
import type { SettingsFrom } from '../router';
import { deleteAllSessions, removeAllState, useAppData } from '../state/hooks';
import { store } from '../state/store';
import { S, S_TOOLS, type S_APP } from '../strings';

// 설정 화면(작업 지시서 8 고침 3의 1-5 2번). 시작 화면과 기록 화면에서 들어온다.
// 쓰는 법 보기, 개인정보 안내(사실만), 기록 모두 지우기(기록 화면과 같은 기능과 확인 절차), 앱 버전만 둔다.
// 화면 모드, 이름, 학교, 목표 점수는 넣지 않는다.

/**
 * 개인정보 안내의 줄. 무엇을 어디에 저장하고 무엇을 보내지 않는지 사실만 적는다. 한 줄에 한 가지다.
 * appText 는 앱 안에서만 쓰는 문구(platform.appText, 브라우저면 null)이고, storageOk 는 기록을 저장할 수 있는지,
 * remote 는 껍데기가 시험 자료를 넘겨줬는지(시험 선택 화면의 받은 자료 안내와 같은 조건)다.
 * 저장하지 못하는 동안에는 저장한다고 적지 않고 저장하지 못한다는 사실을 적는다.
 */
export function privacyLines(appText: typeof S_APP | null, storageOk: boolean, remote: boolean): string[] {
  if (appText) {
    return [
      S.settings.signUp,
      storageOk ? appText.storeApp : appText.storageFailed,
      // 받은 시험 자료가 있으면 그 안내가 "넣은 답과 기록은 보내지 않아요"까지 적어서 같은 말을 두 번 하지 않는다.
      remote ? appText.remoteSource : S.settings.noSend,
      appText.historyNote,
    ];
  }
  if (!storageOk) return [S.settings.signUp, S.history.storageFailed, S.settings.noSend];
  return [S.settings.signUp, S.settings.storeWeb, S.settings.noSend, S.settings.clearWeb];
}

export function Settings({ from }: { from: SettingsFrom }) {
  const data = useAppData();
  const status = useSyncExternalStore(store.subscribeStatus, store.getStatus, store.getStatus);
  const { remote } = useCatalog();
  const howTo = useHowTo();
  const confirm = useLayerOpener();
  const [removed, setRemoved] = useState('');
  const privacyId = useId();
  const recordsId = useId();
  const versionId = useId();
  // 받은 시험 자료 안내는 시험 선택 화면과 같은 조건에서만 적는다(넘겨받은 자료가 없으면 받는 일도 없다).
  const appRemote = platform.remoteBridge && remote !== null;
  const lines = privacyLines(platform.appText, status.ok, appRemote);
  const state = removeAllState(data);
  const count = data.sessions.length;

  return (
    <Screen
      top={<TopBar back={from === 'history' ? '/history' : '/'} title={S.settings.title} />}
      // 들어온 곳의 탭을 지금 탭으로 둔다(다른 하위 화면처럼 탭 줄을 둔다).
      tabs={from === 'history' ? 'history' : 'current'}
      // 넘겨받은 새 자료로 받은 자료 안내 줄이 생기면 아래 버튼의 자리가 내려간다. 그때는 잠깐 막는다(기록 화면과 같다).
      shiftKey={appRemote ? 'remote' : 'none'}
      layer={
        confirm.isOpen ? (
          <ConfirmDialog
            title={S.history.confirmAll}
            body={S.settings.removeAllBody(count)}
            yes={S.history.confirmYes}
            no={S.history.confirmNo}
            onNo={confirm.close}
            onYes={() => {
              deleteAllSessions();
              setRemoved(S.settings.removed);
              confirm.close();
            }}
          />
        ) : (
          howTo.sheet
        )
      }
    >
      <button type="button" className="btn btn--secondary btn--block" data-testid="settings-howto" onClick={howTo.open}>
        {S.guide.open}
      </button>

      <section className="mt8" aria-labelledby={privacyId} data-testid="settings-privacy">
        <h2 className="group" id={privacyId}>
          {S.settings.privacyTitle}
        </h2>
        {/* 목록 표시(점이나 번호)가 없는 목록을 WebKit 은 목록으로 알리지 않아서 role="list" 를 적는다(시작 화면의 네 걸음과 같다). */}
        <ul className="rule-list facts card mt3" role="list">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {/* 측정이 진행 중이면 기록 화면처럼 모두 지우기를 두지 않는다(앞 참가자의 기록까지 지우지 않게). */}
      {state === 'measuring' ? null : (
        <section className="mt8" aria-labelledby={recordsId} data-testid="settings-records">
          <h2 className="group" id={recordsId}>
            {S.settings.recordsTitle}
          </h2>
          <div className="card mt3">
          {/* __SA_TOOLS__ 를 함께 적어 두면 앱 배포용 묶음에서는 이 글자가 빌드할 때 빠진다(기록 화면과 같다). */}
          {state === 'test-device' ? (
            __SA_TOOLS__ ? (
              <p data-testid="settings-test-device">
                {S_TOOLS.testDevice}
              </p>
            ) : null
          ) : (
            <>
              <p className="sub" data-testid="settings-records-count">
                {state === 'ready' ? S.settings.recordsCount(count) : S.settings.recordsEmpty}
              </p>
              {/* 지울 기록이 없어도 버튼을 남겨 둔다(쓸 수 없는 모양). 모두 지운 뒤에 초점이 이 버튼으로 돌아온다. */}
              <button
                type="button"
                className="btn btn--secondary btn--block mt3"
                data-testid="settings-remove-all"
                aria-disabled={state === 'ready' ? undefined : 'true'}
                onClick={(e) => {
                  if (state === 'ready') confirm.open(e);
                }}
              >
                {S.history.removeAll}
              </button>
            </>
          )}
          </div>
        </section>
      )}

      <section className="mt8" aria-labelledby={versionId} data-testid="settings-version-section">
        <h2 className="group" id={versionId}>
          {S.settings.versionTitle}
        </h2>
        <p className="card mt3" data-testid="settings-version">
          {__SA_VERSION__}
        </p>
      </section>

      {/* 모두 지운 뒤의 알림. 처음부터 붙여 두고 글자만 바꾼다(ui.tsx 의 LiveRegion). */}
      <LiveRegion text={removed} testId="settings-live" />
    </Screen>
  );
}
