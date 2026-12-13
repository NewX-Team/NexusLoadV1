"use client";

import Link, { type LinkProps } from "next/link";
import {
  createContext,
  useContext,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

export type AuthMode = "login" | "register";

interface AuthTransitionContextValue {
  activeMode: AuthMode;
  isTransitioning: boolean;
  navigateAuth: (href: string) => void;
}

const AuthTransitionContext =
  createContext<AuthTransitionContextValue | null>(null);

export function AuthTransitionProvider({
  value,
  children,
}: {
  value: AuthTransitionContextValue;
  children: ReactNode;
}) {
  return (
    <AuthTransitionContext.Provider value={value}>
      {children}
    </AuthTransitionContext.Provider>
  );
}

export function useAuthTransition() {
  return useContext(AuthTransitionContext);
}

type AuthTransitionLinkProps = LinkProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    href: string;
    children: ReactNode;
  };

export function AuthTransitionLink({
  href,
  onClick,
  children,
  ...rest
}: AuthTransitionLinkProps) {
  const transition = useAuthTransition();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented) return;

    // Preserve standard browser behavior for new-tab / modifier / non-primary clicks
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    if (transition) {
      event.preventDefault();
      transition.navigateAuth(href);
    }
  }

  return (
    <Link href={href} onClick={handleClick} {...rest}>
      {children}
    </Link>
  );
}
