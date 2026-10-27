import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { staffStudents } from './staff-data';
import { StaffSearch } from './staff-controls';

export function TeacherStudents() {
  const [search, setSearch] = useState('');
  const students = staffStudents.filter(
    (item) =>
      item.mentor === 'Ngọc Anh' &&
      item.name.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')),
  );
  return (
    <div className="flex flex-col gap-6">
      <StaffSearch value={search} onChange={setSearch} label="Tìm học viên" />
      <div className="roster-list">
        {students.map((student) => (
          <Link key={student.id} to={student.id} className="roster-row">
            <Avatar size="lg">
              <AvatarFallback>
                {student.name
                  .split(' ')
                  .map((part) => part[0])
                  .join('')}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="font-medium">{student.name}</p>
              <p className="mt-2 text-sm text-muted-foreground">{student.course}</p>
            </div>
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        ))}
      </div>
      {!students.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Không tìm thấy học viên</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
