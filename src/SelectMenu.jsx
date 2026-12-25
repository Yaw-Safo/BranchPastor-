import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";

function normalizeOptions(options) {
  return options.map((option) => {
    if (typeof option === "string") {
      return { value: option, label: option, description: "", meta: "" };
    }
    return {
      value: String(option.value ?? ""),
      label: option.label ?? String(option.value ?? ""),
      description: option.description || "",
      meta: option.meta || "",
      disabled: Boolean(option.disabled),
    };
  });
}

export default function SelectMenu({
  value,
  onChange,
  options = [],
  placeholder = "Select an option",
  ariaLabel = "",
  searchable = false,
  searchPlaceholder = "Search options…",
  emptyMessage = "No matching options",
  disabled = false,
  bare = false,
  className = "",
  triggerClassName = "",
  popupClassName = "",
  id,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState(null);
  const triggerRef = useRef(null);
  const popupRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const normalizedOptions = useMemo(() => normalizeOptions(options), [options]);
  const selected = normalizedOptions.find((option) => option.value === String(value ?? ""));
  const filteredOptions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!searchable || !query) return normalizedOptions;
    return normalizedOptions.filter((option) =>
      [option.label, option.description, option.meta]
        .some((text) => String(text || "").toLocaleLowerCase().includes(query)),
    );
  }, [normalizedOptions, search, searchable]);

  function updatePosition() {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const gap = 6;
    const margin = 10;
    const availableBelow = window.innerHeight - rect.bottom - gap - margin;
    const availableAbove = rect.top - gap - margin;
    const openAbove = availableBelow < 190 && availableAbove > availableBelow;
    const availableHeight = openAbove ? availableAbove : availableBelow;
    setPosition({
      position: "fixed",
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: Math.min(Math.max(rect.width, 190), window.innerWidth - 16),
      maxHeight: Math.max(150, Math.min(320, availableHeight)),
      ...(openAbove
        ? { bottom: window.innerHeight - rect.top + gap }
        : { top: rect.bottom + gap }),
    });
  }

  function close(restoreFocus = false) {
    setOpen(false);
    setSearch("");
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }

  function selectOption(option) {
    if (option.disabled) return;
    onChange?.(option.value);
    close(true);
  }

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return undefined;
    }
    updatePosition();
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutsideClick = (event) => {
      if (triggerRef.current?.contains(event.target)) return;
      if (popupRef.current?.contains(event.target)) return;
      close();
    };
    const handleViewportChange = () => updatePosition();
    document.addEventListener("pointerdown", handleOutsideClick);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const selectedIndex = normalizedOptions.findIndex((option) => option.value === String(value ?? ""));
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    const timer = window.setTimeout(() => {
      if (searchable) searchRef.current?.focus();
      else popupRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, normalizedOptions, searchable, value]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeOption = listRef.current.querySelector(`[data-option-index="${activeIndex}"]`);
    activeOption?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, filteredOptions.length]);

  function handlePopupKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (!filteredOptions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % filteredOptions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + filteredOptions.length) % filteredOptions.length);
    } else if (event.key === "Enter" && popupRef.current?.contains(document.activeElement)) {
      event.preventDefault();
      selectOption(filteredOptions[activeIndex] || filteredOptions[0]);
    }
  }

  return (
    <div className={`select-menu${bare ? " select-menu-bare" : ""}${className ? ` ${className}` : ""}`}>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className={`select-menu-trigger${bare ? " select-menu-trigger-bare" : ""}${open ? " is-open" : ""}${triggerClassName ? ` ${triggerClassName}` : ""}`}
        aria-label={ariaLabel || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            close();
          }
        }}
      >
        <span className={`select-menu-value${selected ? "" : " is-placeholder"}`}>
          {selected?.label || placeholder}
        </span>
        <ChevronDown size={15} className="select-menu-chevron" aria-hidden="true" />
      </button>

      {open && position && createPortal(
        <div
          ref={popupRef}
          className={`select-menu-popup${popupClassName ? ` ${popupClassName}` : ""}`}
          style={position}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          tabIndex={-1}
          onKeyDown={handlePopupKeyDown}
        >
          {searchable && (
            <div className="select-menu-search">
              <Search size={14} aria-hidden="true" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
              />
            </div>
          )}
          <div ref={listRef} className="select-menu-list">
            {filteredOptions.length ? filteredOptions.map((option, index) => {
              const isSelected = option.value === String(value ?? "");
              return (
                <button
                  key={option.value || `option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-option-index={index}
                  className={`select-menu-option${isSelected ? " is-selected" : ""}${index === activeIndex ? " is-active" : ""}`}
                  disabled={option.disabled}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectOption(option)}
                >
                  <span className="select-menu-option-text">
                    <strong>{option.label}</strong>
                    {(option.description || option.meta) && (
                      <small>{[option.description, option.meta].filter(Boolean).join(" · ")}</small>
                    )}
                  </span>
                  {isSelected && <Check size={15} className="select-menu-check" aria-hidden="true" />}
                </button>
              );
            }) : (
              <div className="select-menu-empty">{emptyMessage}</div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
