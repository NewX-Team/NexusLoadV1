"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface AppSelectOption {
  value: string;
  label: string;
  description?: string;
  group?: string;
  disabled?: boolean;
  keywords?: string;
}

export interface AppSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  options: AppSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  className?: string;
  minMenuWidth?: number;
}

interface FloatingPosition {
  top: number;
  bottom: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: "bottom" | "top";
}

export function AppSelect({
  id,
  ariaLabel,
  value,
  onChange,
  options,
  placeholder = "Pilih...",
  disabled = false,
  invalid = false,
  searchable = false,
  searchPlaceholder = "Cari pilihan...",
  emptyMessage = "Tidak ada pilihan yang cocok.",
  className = "",
  minMenuWidth,
}: AppSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [position, setPosition] = useState<FloatingPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const typeaheadRef = useRef<{ buffer: string; timerId: number | null }>({
    buffer: "",
    timerId: null,
  });

  const baseId = useId();
  const triggerDomId = id || `${baseId}-select`;
  const listboxId = `${baseId}-listbox`;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.description ?? ""} ${
        opt.group ?? ""
      } ${opt.keywords ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [options, searchable, searchQuery]);

  // Compute group headers cleanly while preserving filtered item indices
  const groupedItems = useMemo(() => {
    const entries: Array<
      | { kind: "group"; groupLabel: string; key: string }
      | { kind: "option"; option: AppSelectOption; flatIndex: number }
    > = [];
    let lastGroup: string | undefined = undefined;
    filteredOptions.forEach((opt, index) => {
      if (opt.group && opt.group !== lastGroup) {
        entries.push({
          kind: "group",
          groupLabel: opt.group,
          key: `group-${opt.group}-${index}`,
        });
        lastGroup = opt.group;
      }
      entries.push({ kind: "option", option: opt, flatIndex: index });
    });
    return entries;
  }, [filteredOptions]);

  const computePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;

    const rect = triggerEl.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const gap = 6;
    const edgePadding = 8;

    const desiredWidth = Math.max(rect.width, minMenuWidth ?? 0);
    const width = Math.min(desiredWidth, viewportWidth - edgePadding * 2);

    const spaceBelow = viewportHeight - rect.bottom - edgePadding - gap;
    const spaceAbove = rect.top - edgePadding - gap;

    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow;
    const placement: "bottom" | "top" = openUpward ? "top" : "bottom";
    const availableHeight = openUpward ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(130, Math.min(310, availableHeight));

    const maxLeft = Math.max(edgePadding, viewportWidth - width - edgePadding);
    const left = Math.max(edgePadding, Math.min(rect.left, maxLeft));

    const top = openUpward
      ? Math.max(edgePadding, rect.top - gap)
      : Math.min(viewportHeight - edgePadding, rect.bottom + gap);
    const bottom = viewportHeight - top;

    setPosition({ top, bottom, left, width, maxHeight, placement });
  }, [minMenuWidth]);

  const closeListbox = useCallback(
    (returnFocus = false) => {
      setIsOpen(false);
      setSearchQuery("");
      setHighlightedIndex(-1);
      if (returnFocus) {
        requestAnimationFrame(() => {
          document.getElementById(triggerDomId)?.focus();
        });
      }
    },
    [triggerDomId]
  );

  const openListbox = useCallback(() => {
    if (disabled) return;
    computePosition();
    setSearchQuery("");
    const currentIdx = options.findIndex(
      (opt) => opt.value === value && !opt.disabled
    );
    const fallbackIdx = options.findIndex((opt) => !opt.disabled);
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : fallbackIdx);
    setIsOpen(true);
  }, [disabled, computePosition, options, value]);

  const selectOption = useCallback(
    (opt: AppSelectOption) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeListbox(true);
    },
    [onChange, closeListbox]
  );

  // Move focus to search box when searchable panel opens
  useEffect(() => {
    if (!isOpen) return;
    if (searchable) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [isOpen, searchable]);

  // Reposition on window resize / scroll (capture phase catches scrolling containers)
  useEffect(() => {
    if (!isOpen) return;

    function handleViewportChange() {
      computePosition();
    }

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      closeListbox(false);
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeListbox(true);
      }
    }

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape, true);

    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape, true);
    };
  }, [isOpen, computePosition, closeListbox]);

  // Keep highlighted option scrolled into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    const targetOption = document.getElementById(
      `${listboxId}-opt-${highlightedIndex}`
    );
    targetOption?.scrollIntoView({ block: "nearest" });
  }, [isOpen, highlightedIndex, listboxId]);

  // Clean up typeahead timer on unmount
  useEffect(() => {
    const refSnapshot = typeaheadRef.current;
    return () => {
      if (refSnapshot.timerId !== null) {
        window.clearTimeout(refSnapshot.timerId);
      }
    };
  }, []);

  function findNextEnabledIndex(start: number, step: 1 | -1): number {
    if (filteredOptions.length === 0) return -1;
    let idx = start;
    for (let i = 0; i < filteredOptions.length; i += 1) {
      idx = (idx + step + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[idx].disabled) {
        return idx;
      }
    }
    return -1;
  }

  function findFirstEnabledIndex(): number {
    return filteredOptions.findIndex((o) => !o.disabled);
  }

  function findLastEnabledIndex(): number {
    for (let i = filteredOptions.length - 1; i >= 0; i -= 1) {
      if (!filteredOptions[i].disabled) return i;
    }
    return -1;
  }

  function handleTypeaheadChar(char: string) {
    const state = typeaheadRef.current;
    state.buffer += char.toLowerCase();
    if (state.timerId !== null) {
      window.clearTimeout(state.timerId);
    }
    state.timerId = window.setTimeout(() => {
      state.buffer = "";
      state.timerId = null;
    }, 500);

    const matchIndex = filteredOptions.findIndex(
      (opt) =>
        !opt.disabled && opt.label.toLowerCase().startsWith(state.buffer)
    );
    if (matchIndex >= 0) {
      if (isOpen) {
        setHighlightedIndex(matchIndex);
      } else {
        onChange(filteredOptions[matchIndex].value);
      }
    }
  }

  function handleKeyboardNavigation(
    event: ReactKeyboardEvent<HTMLElement>,
    fromSearchInput = false
  ) {
    if (disabled) return;

    if (event.key === "Tab") {
      if (isOpen) closeListbox(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        openListbox();
        return;
      }
      const next =
        highlightedIndex < 0
          ? findFirstEnabledIndex()
          : findNextEnabledIndex(highlightedIndex, 1);
      if (next >= 0) setHighlightedIndex(next);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        openListbox();
        return;
      }
      const prev =
        highlightedIndex < 0
          ? findLastEnabledIndex()
          : findNextEnabledIndex(highlightedIndex, -1);
      if (prev >= 0) setHighlightedIndex(prev);
      return;
    }

    if (event.key === "Home" && isOpen && !fromSearchInput) {
      event.preventDefault();
      const first = findFirstEnabledIndex();
      if (first >= 0) setHighlightedIndex(first);
      return;
    }

    if (event.key === "End" && isOpen && !fromSearchInput) {
      event.preventDefault();
      const last = findLastEnabledIndex();
      if (last >= 0) setHighlightedIndex(last);
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      if (!isOpen) {
        openListbox();
        return;
      }
      const chosen = filteredOptions[highlightedIndex];
      if (chosen && !chosen.disabled) {
        selectOption(chosen);
      }
      return;
    }

    if (event.key === " " && !fromSearchInput) {
      event.preventDefault();
      if (!isOpen) {
        openListbox();
        return;
      }
      const chosen = filteredOptions[highlightedIndex];
      if (chosen && !chosen.disabled) {
        selectOption(chosen);
      }
      return;
    }

    if (
      !fromSearchInput &&
      !searchable &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      handleTypeaheadChar(event.key);
    }
  }

  const activeDescendantId =
    isOpen && highlightedIndex >= 0 && filteredOptions[highlightedIndex]
      ? `${listboxId}-opt-${highlightedIndex}`
      : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerDomId}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={activeDescendantId}
        aria-label={ariaLabel}
        onClick={() => {
          if (isOpen) {
            closeListbox(false);
          } else {
            openListbox();
          }
        }}
        onKeyDown={(e) => handleKeyboardNavigation(e, false)}
        className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8754D]/40 disabled:cursor-not-allowed disabled:bg-[#ECE7DA] disabled:opacity-65 sm:min-h-10 ${
          invalid
            ? "border-[#8C3318] bg-[#FBF9F4] text-[#18324B]"
            : isOpen
            ? "border-[#18324B] bg-[#FBF9F4] text-[#18324B] ring-2 ring-[#C8754D]/30"
            : "border-[#18324B]/22 bg-[#FBF9F4] text-[#18324B] hover:border-[#18324B]/42"
        } ${className}`}
      >
        <span
          className={`min-w-0 flex-1 truncate ${
            selectedOption ? "font-medium text-[#18324B]" : "text-[#18324B]/50"
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#18324B]/65 transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </button>

      {isOpen &&
        position &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            onKeyDown={(e) => {
              if (!searchable) {
                handleKeyboardNavigation(e, false);
              }
            }}
            style={{
              position: "fixed",
              left: `${position.left}px`,
              width: `${position.width}px`,
              ...(position.placement === "top"
                ? { bottom: `${position.bottom}px` }
                : { top: `${position.top}px` }),
            }}
            className="app-dropdown-enter z-[80] flex flex-col overflow-hidden rounded-[6px] border border-[#18324B]/24 bg-[#FBF9F4] text-[#18324B] shadow-[0_12px_28px_-14px_rgba(24,50,75,0.34)]"
          >
            {searchable && (
              <div className="border-b border-[#18324B]/12 bg-[#F4F1E8]/70 p-2">
                <div className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#18324B]/55"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setHighlightedIndex(0);
                    }}
                    onKeyDown={(e) => handleKeyboardNavigation(e, true)}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    aria-controls={listboxId}
                    aria-activedescendant={activeDescendantId}
                    className="min-h-9 w-full rounded-[4px] border border-[#18324B]/20 bg-[#FBF9F4] py-1.5 pr-8 pl-8 text-xs text-[#18324B] placeholder:text-[#18324B]/45 focus:border-[#18324B] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setHighlightedIndex(0);
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Hapus kata kunci pencarian"
                      className="absolute right-1.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[#18324B]/60 hover:bg-[#ECE7DA] hover:text-[#18324B]"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.8} />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              id={listboxId}
              role="listbox"
              aria-labelledby={triggerDomId}
              style={{ maxHeight: `${position.maxHeight}px` }}
              className="overflow-y-auto p-1.5"
            >
              {groupedItems.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-[#18324B]/64">
                  {emptyMessage}
                </p>
              ) : (
                groupedItems.map((entry) => {
                  if (entry.kind === "group") {
                    return (
                      <div
                        key={entry.key}
                        role="presentation"
                        className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-[0.1em] text-[#9A4B28]"
                      >
                        {entry.groupLabel}
                      </div>
                    );
                  }

                  const { option, flatIndex } = entry;
                  const isSelected = option.value === value;
                  const isHighlighted = flatIndex === highlightedIndex;

                  return (
                    <button
                      key={`${option.value}-${flatIndex}`}
                      id={`${listboxId}-opt-${flatIndex}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={option.disabled || undefined}
                      disabled={option.disabled}
                      onMouseEnter={() => {
                        if (!option.disabled) setHighlightedIndex(flatIndex);
                      }}
                      onClick={() => {
                        if (option.disabled) return;
                        onChange(option.value);
                        closeListbox(true);
                      }}
                      className={`flex min-h-11 w-full items-start justify-between gap-2.5 rounded-[4px] px-2.5 py-2 text-left text-xs transition-colors focus:outline-none sm:min-h-10 ${
                        option.disabled
                          ? "cursor-not-allowed text-[#18324B]/38 opacity-65"
                          : isSelected
                          ? "cursor-pointer border-l-2 border-[#C8754D] bg-[#ECE7DA] pl-2 font-semibold text-[#18324B]"
                          : isHighlighted
                          ? "cursor-pointer bg-[#F4F1E8] text-[#18324B]"
                          : "cursor-pointer text-[#18324B] hover:bg-[#F4F1E8]"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block leading-snug">{option.label}</span>
                        {option.description && (
                          <span className="mt-0.5 block text-[11px] font-normal leading-snug text-[#18324B]/64">
                            {option.description}
                          </span>
                        )}
                      </span>

                      {isSelected && (
                        <Check
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9A4B28]"
                          strokeWidth={2.2}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
