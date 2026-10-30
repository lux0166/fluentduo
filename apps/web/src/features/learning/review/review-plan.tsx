import { Check, Circle } from 'lucide-react';
import { Link } from 'react-router';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { reviewGoal, reviewStages } from './review-data';

export function ReviewPlan({ showActivities = true }: { showActivities?: boolean }) {
  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <section className="goal-summary">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="context-label">Mục tiêu</h2>
          <Badge variant="secondary">Đã công bố · Bản 2</Badge>
        </div>
        <p className="mt-4 max-w-2xl text-xl font-semibold leading-relaxed">{reviewGoal}</p>
        <div className="mt-6 max-w-xl">
          <p className="mb-3 text-sm text-muted-foreground">4/12 nội dung hoàn thành</p>
          <Progress value={100 / 3} aria-label="4 trên 12 nội dung hoàn thành" />
        </div>
      </section>
      <Accordion type="multiple" defaultValue={['meetings']} className="stage-list">
        {reviewStages.map((stage, index) => (
          <AccordionItem key={stage.id} value={stage.id}>
            <AccordionTrigger>
              <span className="flex items-center gap-4">
                <span className="stage-index">{index + 1}</span>
                <span className="flex flex-col gap-2 text-left">
                  <span>{stage.title}</span>
                  <span className="text-sm font-normal text-muted-foreground">
                    {stage.period} · {stage.items.filter((item) => item.complete).length}/
                    {stage.items.length} nội dung
                  </span>
                </span>
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <ul className="stage-items">
                {stage.items.map((item) => (
                  <li key={item.title}>
                    {item.complete ? (
                      <Check
                        className="size-4 text-success-foreground"
                        aria-label="Đã hoàn thành"
                      />
                    ) : (
                      <Circle
                        className="size-4 text-muted-foreground"
                        aria-label="Chưa hoàn thành"
                      />
                    )}
                    {showActivities && item.assignmentId ? (
                      <Link
                        to={`/preview/student/assignments/${item.assignmentId}`}
                        className="plan-activity-link"
                      >
                        {item.title}
                        <span aria-hidden="true"> →</span>
                      </Link>
                    ) : (
                      <span>{item.title}</span>
                    )}
                  </li>
                ))}
              </ul>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}
