"use client";

/* Old address of the tailor flow. Tailoring now happens inside the job's Resume tab (no extra page), so links and
   notifications that still point here land there. */
import { useRouter } from "next/navigation";
import { use, useEffect } from "react";

export default function TailorRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  useEffect(() => {
    router.replace(`/jobs/${id}?tab=resume`);
  }, [id, router]);
  return null;
}
