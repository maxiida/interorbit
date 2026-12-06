import { redirect } from 'next/navigation';

export default function NewRecordPage() {
  redirect('/records?create=1');
}
