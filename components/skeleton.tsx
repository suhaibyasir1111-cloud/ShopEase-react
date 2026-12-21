"use client";

type Props = {
  className?: string;
  width?: string;
  height?: string;
};

export function Skeleton({
  className = "",
  width = "100%",
  height = "24px",
}: Props) {
  return (
    <div
      className={`animate-pulse rounded-md bg-gray-200 ${className}`}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}
