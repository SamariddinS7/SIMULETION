import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-[#07090E] text-slate-100">
      <h2 className="text-2xl font-bold mb-2">Page Not Found</h2>
      <p className="text-slate-400 mb-4">Could not find requested resource</p>
      <Link href="/" className="px-4 py-2 bg-cyan-600 text-white rounded-md hover:bg-cyan-500">
        Return Home
      </Link>
    </div>
  );
}
