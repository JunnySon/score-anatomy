import { useEffect, useRef, useState, type MouseEvent } from 'react';

/**
 * 떠 있는 층(바텀시트, 확인 대화상자)을 연 버튼을 기억했다가, 층이 닫히면 그 버튼으로 초점을 돌려준다(작업 지시서 8 고침 3의 3-2 6번).
 * 층(src/components/ui.tsx 의 useModalLayer)은 열릴 때 초점이 있던 요소로 초점을 돌려주는데, 손가락으로 누르면 0.3.4 의 mousedown 처리
 * (src/tapGuard.ts) 때문에 버튼이 초점을 받지 않고 사파리는 원래 눌러도 버튼에 초점을 주지 않아서, 그 요소가 화면 본문이 된다.
 * 그래서 층이 본문으로 초점을 돌려놓은 뒤(닫힌 층의 정리가 먼저 돈다) 이 훅이 연 버튼으로 다시 옮긴다. 층과 버튼의 모양은 바꾸지 않는다.
 */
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
    const el = opener.current;
    opener.current = null;
    // 연 버튼이 화면에 남아 있을 때만 옮긴다(기록을 모두 지운 뒤에도 그 버튼은 남는다).
    if (el && el.isConnected) el.focus({ preventScroll: true });
  }, [isOpen]);
  return {
    isOpen,
    open: (e) => {
      opener.current = e.currentTarget;
      setOpen(true);
    },
    close: () => setOpen(false),
  };
}
