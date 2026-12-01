import { STEP_GLYPHS } from './glyphs';
import { useLayerOpener } from './opener';
import { BottomSheet } from './ui';
import { S } from '../strings';

// 쓰는 법 바텀시트(작업 지시서 8 고침 3의 1-5 3번). 지금 있는 바텀시트 부품으로 만들고, 시작, 설정, 표시 화면에서 연다.
// 주소가 아니라 연 화면의 상태라서 처음 켰을 때 저절로 뜨지 않고, 열고 닫아도 기록에 아무것도 남기지 않는다.

/** 네 걸음을 칸 그림 하나와 한 줄씩으로 보여 준다. 표시하기에는 예를 하나 든다. */
export function HowToSheet({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheet title={S.guide.title} onClose={onClose}>
      {/* 목록 표시(점이나 번호)가 없는 목록을 WebKit 은 목록으로 알리지 않아서 role="list" 를 적는다(시작 화면의 네 걸음과 같다). */}
      <ol className="howto" role="list" data-testid="howto-steps">
        {S.guide.steps.map((name, i) => {
          const Glyph = STEP_GLYPHS[i]!;
          return (
            <li key={name} className="howto__item" data-testid="howto-step">
              <span className="steps4__tile">
                <Glyph />
              </span>
              <div className="howto__text">
                <p className="strong" data-testid="howto-step-name">
                  {name}
                </p>
                <p className="sub">{S.guide.lines[i]}</p>
                {i === 1 ? (
                  <p className="msg msg--plain mt2" data-testid="howto-example">
                    {S.guide.markExample}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </BottomSheet>
  );
}

/** 쓰는 법을 여는 버튼과 바텀시트. sheet 를 화면(Screen)의 layer 에 넣는다. 닫으면 연 버튼으로 초점이 돌아온다. */
export function useHowTo() {
  const layer = useLayerOpener();
  return { open: layer.open, sheet: layer.isOpen ? <HowToSheet onClose={layer.close} /> : null };
}
