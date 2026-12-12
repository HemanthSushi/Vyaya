interface LoaderProps {
  className?: string;
}

/** Minimalist 3-bar pulse loader adapted for light and dark themes. */
export function Loader({ className = "h-48 w-full" }: LoaderProps) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={`flex items-center justify-center ${className}`}
    >
      <div className="vyaya-bar-loader">
        <span className="vyaya-bar" />
        <span className="vyaya-bar" />
        <span className="vyaya-bar" />
      </div>
    </div>
  );
}

export default Loader;
