'use client';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-[#07090E] text-slate-100">
      <h2 className="text-2xl font-bold mb-2">Something went wrong!</h2>
      <button
        onClick={() => reset()}
        className="px-4 py-2 bg-cyan-600 text-white rounded-md hover:bg-cyan-500"
      >
        Try again
      </button>
    </div>
  );
}
