import { redirect } from 'next/navigation';

export default function RecordDetailPage({
  params,
}: {
  params: { id: string };
}) {
  redirect(`/records?detail=${params.id}&detailTab=info`);
}
