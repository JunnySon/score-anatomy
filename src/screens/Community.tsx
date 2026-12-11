import { useId } from 'react';
import { Badge, Screen, TabIcon, TopBar } from '../components/ui';
import { S } from '../strings';

// 커뮤니티 탭(#/community, 사용자 결정 2026-12-08). 아직 열지 않았다.
// 신고, 차단, 걸러 내기를 갖추기 전에는 글을 보여 주지도 받지도 않는다. 게시글 예시를 지어내지 않고 글쓰기 버튼도 두지 않는다.
// 서버를 부르지 않는다(실행 중 외부 요청 0건).

export function Community() {
  const emptyId = useId();
  return (
    <Screen top={<TopBar title={S.community.title} />} tabs="community">
      <p className="tnote" data-testid="community-rule">
        {S.community.rule}
      </p>
      <section className="tempty mt6" aria-labelledby={emptyId} data-testid="community-empty">
        <TabIcon name="community" />
        <h2 className="tsec__title" id={emptyId}>
          <Badge>{S.community.pending}</Badge>
        </h2>
        <p>{S.community.emptyBody}</p>
      </section>
    </Screen>
  );
}
