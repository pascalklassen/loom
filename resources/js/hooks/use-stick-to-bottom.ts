import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const nearBottomPx = 32;

type StickToBottom = {
    scrollerRef: RefObject<HTMLDivElement | null>;
    contentRef: RefObject<HTMLDivElement | null>;
    /** False once the user has scrolled up: offer a way back down. */
    atBottom: boolean;
    scrollToBottom: () => void;
};

/**
 * Keeps a scroller pinned to its bottom while its content grows, for as long as the user stays there.
 * Scrolling up releases it; reaching the bottom again, or `scrollToBottom`, pins it back.
 */
export function useStickToBottom(): StickToBottom {
    const scrollerRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const stuck = useRef(true);
    const [atBottom, setAtBottom] = useState(true);

    const scrollToBottom = useCallback(() => {
        const scroller = scrollerRef.current;
        if (scroller === null) {
            return;
        }
        stuck.current = true;
        setAtBottom(true);
        scroller.scrollTop = scroller.scrollHeight;
    }, []);

    useEffect(() => {
        const scroller = scrollerRef.current;
        const content = contentRef.current;
        if (scroller === null || content === null) {
            return;
        }

        let lastTop = scroller.scrollTop;

        // Only an upward move away from the bottom releases the pin: content growing under the
        // viewport, or the browser re-anchoring it, never does.
        const onScroll = () => {
            const top = scroller.scrollTop;
            const near = scroller.scrollHeight - top - scroller.clientHeight <= nearBottomPx;

            if (near) {
                stuck.current = true;
            } else if (top < lastTop - 1) {
                stuck.current = false;
            }

            lastTop = top;
            setAtBottom(stuck.current);
        };

        const pin = () => {
            if (stuck.current) {
                scroller.scrollTop = scroller.scrollHeight;
            }
        };

        const observer = new ResizeObserver(pin);
        observer.observe(content);
        observer.observe(scroller);
        scroller.addEventListener('scroll', onScroll, { passive: true });
        pin();

        return () => {
            observer.disconnect();
            scroller.removeEventListener('scroll', onScroll);
        };
    }, []);

    return { scrollerRef, contentRef, atBottom, scrollToBottom };
}
