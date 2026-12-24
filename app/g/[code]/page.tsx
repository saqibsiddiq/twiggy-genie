import { GroupOrder } from "@/components/group-order";

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  return <GroupOrder code={(await params).code} />;
}
