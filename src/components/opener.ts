import { useEffect, useRef, useState, type MouseEvent } from 'react';

/**
 * 떠 있는 층(바텀시트, 확인 대화상자)을 연 버튼을 기억했다가, 층이 닫히면 그 버튼으로 초점을 돌려준다(작업 지시서 8 고침 3의 3-2 6번).
 * 층(src/components/ui.tsx 의 useModalLayer)은 열릴 때 초점이 있던 요소로 초점을 돌려주는데, 손가락으로 누르면 0.3.4 의 mousedown 처리
 * (src/tapGuard.ts) 때문에 버튼이 초점을 받지 않고 사파리는 원래 눌러도 버튼에 초점을 주지 않아서, 그 요소가 화면 본문일 때가 많다.
 * 그래서 층이 초점을 돌려놓은 뒤(닫힌 층의 정리가 먼저 돈다) 이 훅이 연 버튼으로 다시 옮긴다.
 *
 * 초점 고리는 층을 닫은 입력이 키보드일 때만 그린다(Esc, 닫기 버튼에서 Enter 등). 손가락이나 마우스로 닫았으면 고리 없이 초점만 돌려준다.
 * 손가락으로 쓰는 학생에게 누른 적 없는 고리가 남아 고른 표시(포인트색 2px 테두리)처럼 보이지 않게 하려는 것이다. 층과 버튼의 모양은 바꾸지 않는다.
 */

/** 마지막 입력이 키보드였는지, 손가락이나 마우스였는지. 층을 닫을 때 고리를 그릴지 정한다. */
let lastInput: 'keyboard' | 'pointer' = 'pointer';
/** 고리 없이 초점을 돌려준 버튼(한 번에 하나). 키를 누르거나 초점이 다른 요소로 옮겨 가면 표지를 뗀다. */
let quietEl: HTMLElement | null = null;

function clearQuiet(): void {
  if (!quietEl) return;
  quietEl.removeAttribute('data-quiet-focus');
  quietEl = null;
}

// 앱이 뜨는 순간부터 입력의 종류를 듣는다. 창의 잡기 단계라 층의 Esc 처리(문서의 keydown)보다 먼저 돈다.
if (typeof window !== 'undefined') {
  const pointer = () => {
    lastInput = 'pointer';
  };
  window.addEventListener('pointerdown', pointer, true);
  window.addEventListener('mousedown', pointer, true);
  window.addEventListener('touchstart', pointer, { capture: true, passive: true });
  window.addEventListener(
    'keydown',
    () => {
      lastInput = 'keyboard';
      clearQuiet();
    },
    true,
  );
  // 초점이 다른 요소로 옮겨 가면 표지를 뗀다. 탭이나 앱을 바꿀 때의 blur 는 초점을 옮기지 않아서 표지가 남는다.
  document.addEventListener(
    'focusin',
    (e) => {
      if (quietEl && e.target !== quietEl) clearQuiet();
    },
    true,
  );
}

/**
 * 연 버튼으로 초점을 돌려준다. 손가락이나 마우스로 닫았으면 고리를 그리지 않는다: 고리를 끄는 focus 옵션(focusVisible)을 주고,
 * 그 옵션을 모르는 엔진을 위해 data-quiet-focus 를 붙인다(src/styles/app.css). 층이 이미 이 버튼으로 초점을 돌려놓았으면(열 때 이 버튼에
 * 초점이 있던 경우) 그 초점은 고리를 그릴 수 있어서, 초점을 한 번 떼고 고리 없이 다시 준다.
 */
function focusOpener(el: HTMLElement): void {
  clearQuiet();
  if (lastInput === 'keyboard') {
    el.focus({ preventScroll: true });
    return;
  }
  if (document.activeElement === el) el.blur();
  quietEl = el;
  el.setAttribute('data-quiet-focus', '');
  el.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
}

export function useLayerOpener(): { isOpen: boolean; open: (e: MouseEvent<HTMLElement>) => void; close: () => void } {
  const [isOpen, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    // 연 버튼이 화면에 남아 있을 때만 옮긴다(기록을 모두 지운 뒤에도 그 버튼은 남는다).
    if (opener.current && opener.current.isConnected) focusOpener(opener.current);
  }, [isOpen]);
  // 화면이 사라질 때 이 화면의 버튼에 붙인 표지를 뗀다(초점을 가진 채 문서에서 빠진 요소를 붙잡아 두지 않게).
  useEffect(
    () => () => {
      if (quietEl && quietEl === opener.current) clearQuiet();
    },
    [],
  );
  return {
    isOpen,
    open: (e) => {
      opener.current = e.currentTarget;
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}
