import { useEffect, useRef, useState, type MouseEvent } from 'react';

/**
 * 떠 있는 층(바텀시트, 확인 대화상자)을 연 버튼을 기억했다가, 층이 닫히면 그 버튼으로 초점을 돌려준다(작업 지시서 8 고침 3의 3-2 6번).
 * 층(src/components/ui.tsx 의 useModalLayer)은 열릴 때 초점이 있던 요소로 초점을 돌려주는데, 손가락으로 누르면 0.3.4 의 mousedown 처리
 * (src/tapGuard.ts) 때문에 버튼이 초점을 받지 않고 사파리는 원래 눌러도 버튼에 초점을 주지 않아서, 그 요소가 화면 본문이 된다.
 * 그래서 층이 본문으로 초점을 돌려놓은 뒤(닫힌 층의 정리가 먼저 돈다) 이 훅이 연 버튼으로 다시 옮긴다.
 * 열 때 버튼이 초점을 갖고 있지 않았으면(손가락 누름, 사파리의 클릭) 돌려줄 때 초점 고리를 그리지 않는다(focusOpener).
 * 손가락으로 쓰는 학생에게 누른 적 없는 고리가 남아 고른 표시처럼 보이지 않게 하려는 것이다. 층과 버튼의 모양은 바꾸지 않는다.
 */
export function useLayerOpener(): { isOpen: boolean; open: (e: MouseEvent<HTMLElement>) => void; close: () => void } {
  const [isOpen, setOpen] = useState(false);
  const opener = useRef<{ el: HTMLElement; quiet: boolean } | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (isOpen) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const o = opener.current;
    opener.current = null;
    // 연 버튼이 화면에 남아 있을 때만 옮긴다(기록을 모두 지운 뒤에도 그 버튼은 남는다).
    if (o && o.el.isConnected) focusOpener(o.el, o.quiet);
  }, [isOpen]);
  return {
    isOpen,
    open: (e) => {
      // 키보드(Enter, Space)나 초점을 주는 마우스 클릭으로 열었으면 그 버튼에 이미 초점이 있다.
      opener.current = { el: e.currentTarget, quiet: document.activeElement !== e.currentTarget };
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}

/**
 * 연 버튼으로 초점을 돌려준다. quiet 면 초점 고리를 그리지 않는다: 고리를 끄는 focus 옵션(focusVisible)을 주고,
 * 그 옵션을 모르는 엔진을 위해 data-quiet-focus 를 잠깐 붙인다(src/styles/app.css). 다음 키 누름이나 초점이 떠날 때 뗀다.
 * 그 뒤에 키보드를 쓰면 고리가 평소대로 보인다.
 */
function focusOpener(el: HTMLElement, quiet: boolean): void {
  if (!quiet) {
    el.focus({ preventScroll: true });
    return;
  }
  el.setAttribute('data-quiet-focus', '');
  const clear = () => {
    el.removeAttribute('data-quiet-focus');
    el.removeEventListener('blur', clear);
    document.removeEventListener('keydown', clear, true);
  };
  el.addEventListener('blur', clear);
  document.addEventListener('keydown', clear, true);
  el.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
}
