function Bar({ className = "" }: { className?: string }) {
	return (
		<div
			className={`skeleton animate-pulse rounded bg-slate-200 dark:bg-slate-700 ${className}`}
		/>
	)
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
	return (
		<div className="flex flex-col gap-2">
			{Array.from({ length: rows }).map((_, i) => (
				<div
					className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800"
					key={i}>
					<Bar className="size-5 shrink-0 rounded-full" />
					<div className="flex-1 flex flex-col gap-1.5">
						<Bar className="h-3.5 w-1/3" />
						<Bar className="h-2.5 w-1/5" />
					</div>
					<Bar className="h-7 w-20 shrink-0" />
				</div>
			))}
		</div>
	)
}

export function SkeletonTable({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
	return (
		<div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
			<div className="border-b border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900/40">
				<Bar className="h-3 w-40" />
			</div>
			{Array.from({ length: rows }).map((_, r) => (
				<div className="flex items-center gap-4 border-b border-slate-100 px-3 py-3 last:border-0 dark:border-slate-700/60" key={r}>
					{Array.from({ length: cols }).map((_, c) => (
						<Bar className={`h-3 ${c === 0 ? "w-32" : "w-16"}`} key={c} />
					))}
				</div>
			))}
		</div>
	)
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
	return (
		<div className="flex flex-wrap gap-2">
			{Array.from({ length: count }).map((_, i) => (
				<Bar className="h-8 w-24 rounded-full" key={i} />
			))}
		</div>
	)
}
