import { Module } from '@nestjs/common';
import type { DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppConfig } from './shared/config/app-config';
import { Clock } from './shared/clock/clock';
import { Database } from './shared/database/database';
import { PostgresThrottleStore, ThrottleStore } from './shared/authorization/throttle-store';
import { Pagination } from './shared/database/pagination';
import { Idempotency } from './shared/idempotency/idempotency';
import { RealtimeBusService } from './shared/realtime/realtime-bus.service';
import { RealtimeController } from './shared/realtime/realtime.controller';
import { R2StorageService } from './shared/storage/r2-storage.service';
import { SessionGuard } from './modules/identity/identity.public';
import { HealthController } from './bootstrap/health.controller';
import { AuthController } from './modules/identity/presentation/auth.controller';
import { MfaController } from './modules/identity/presentation/mfa.controller';
import { OAuthController } from './modules/identity/presentation/oauth.controller';
import { PrivacyController } from './modules/identity/presentation/privacy.controller';
import { RbacController } from './modules/identity/presentation/rbac.controller';
import { UserController } from './modules/identity/presentation/user.controller';
import { MfaService } from './modules/identity/application/mfa.service';
import { OAuthService } from './modules/identity/application/oauth.service';
import { PrivacyService } from './modules/identity/application/privacy.service';
import { PasswordHasher } from './modules/identity/application/password-hasher';
import {
  DefaultPasswordResetEmailDispatcher,
  PASSWORD_RESET_EMAIL_DISPATCHER,
  PasswordResetService,
} from './modules/identity/application/password-reset.service';
import { RbacService } from './modules/identity/application/rbac.service';
import { SessionService } from './modules/identity/application/session.service';
import { CsrfService } from './modules/identity/application/csrf.service';
import { UserService } from './modules/identity/application/user.service';
import { PasswordResetRepository } from './modules/identity/infrastructure/password-reset.repository';
import { RbacRepository } from './modules/identity/infrastructure/rbac.repository';
import { SessionRepository } from './modules/identity/infrastructure/session.repository';
import { UserRepository } from './modules/identity/infrastructure/user.repository';
import { AcademicsController } from './modules/academics/academics.controller';
import { AcademicsService } from './modules/academics/academics.service';
import { AcademicsRepository } from './modules/academics/academics.repository';
import { EnrollmentChangesController } from './modules/academics/enrollment-changes.controller';
import { EnrollmentChangesService } from './modules/academics/enrollment-changes.service';
import { PublicCatalogController } from './modules/academics/public-catalog.controller';
import { EnrollmentRequestsController } from './modules/academics/enrollment-requests.controller';
import { EnrollmentRequestsService } from './modules/academics/enrollment-requests.service';
import { BILLING_CONTROLLERS, BILLING_PROVIDERS } from './modules/billing/billing.module';
import { AI_CONTROLLERS, AI_PROVIDERS } from './modules/ai/ai.module';
import { EXAMS_CONTROLLERS, EXAMS_PROVIDERS } from './modules/exams/exams.module';
import { PCE_CONTROLLERS, PCE_PROVIDERS } from './modules/pce/pce.module';
import { SchedulingController } from './modules/scheduling/scheduling.controller';
import { ClassroomController } from './modules/scheduling/classroom.controller';
import { ClassroomProvider } from './modules/scheduling/classroom-provider';
import { ClassroomService } from './modules/scheduling/classroom.service';
import { SubstitutesController } from './modules/scheduling/substitutes.controller';
import { SubstitutesService } from './modules/scheduling/substitutes.service';
import { RecurringAvailabilityService } from './modules/scheduling/recurring-availability.service';
import { DisputesController } from './modules/scheduling/disputes.controller';
import { DisputesService } from './modules/scheduling/disputes.service';
import { AvailabilityService } from './modules/scheduling/availability.service';
import { AvailabilityRepository } from './modules/scheduling/availability.repository';
import { LessonRepository } from './modules/scheduling/lesson.repository';
import { BookingService } from './modules/scheduling/booking.service';
import { LessonSeriesService } from './modules/scheduling/lesson-series.service';
import { LessonStateService } from './modules/scheduling/lesson-state.service';
import { LessonQueryService } from './modules/scheduling/lesson-query.service';
import { MeetingLinkService } from './modules/scheduling/meeting-link.service';
import { OverdueLessonEscalationService } from './modules/scheduling/overdue-escalation.service';
import { RescheduleService } from './modules/scheduling/reschedule.service';
import { TeacherCalendarController } from './modules/scheduling/teacher-calendar.controller';
import { TeacherCalendarService } from './modules/scheduling/teacher-calendar.service';
import { LEARNING_CONTROLLERS, LEARNING_PROVIDERS } from './modules/learning/learning.module';
import {
  NOTIFICATIONS_CONTROLLERS,
  NOTIFICATIONS_PROVIDERS,
} from './modules/notifications/notifications.module';
import { MESSAGING_CONTROLLERS, MESSAGING_PROVIDERS } from './modules/messaging/messaging.module';
import { AuditController } from './modules/audit/audit.controller';
import { AuditService } from './modules/audit/audit.service';
import { AuditRepository } from './modules/audit/infrastructure/audit.repository';
import { LearningHistoryController } from './modules/audit/learning-history.controller';
import { LearningHistoryService } from './modules/audit/learning-history.service';
import { LearningHistoryRepository } from './modules/audit/infrastructure/learning-history.repository';
import { AdmissionsController } from './modules/admissions/admissions.controller';
import { AdmissionsService } from './modules/admissions/admissions.service';
import { PlacementRatersService } from './modules/first-conversation/placement-raters.service';
import { PlacementJobsService } from './modules/first-conversation/placement-jobs.service';
import { PlacementSimulators } from './modules/first-conversation/placement-simulators';
import { AiPlacementGeneratorService } from './modules/first-conversation/ai-assessment.generator';
import { FirstConversationController } from './modules/first-conversation/first-conversation.controller';
import { FirstConversationService } from './modules/first-conversation/first-conversation.service';
import { PlacementVerificationController } from './modules/first-conversation/placement-verification.controller';
import { PlacementRecommendationService } from './modules/first-conversation/placement-recommendation.service';
import { PlacementVerificationService } from './modules/first-conversation/placement-verification.service';
import { AssessmentRagController } from './modules/first-conversation/rag/assessment-rag.controller';
import { AssessmentRagFeedbackService } from './modules/first-conversation/rag/feedback.service';
import { FirstConversationAssessmentController } from './modules/first-conversation/assessment.controller';
import { FirstConversationAssessmentService } from './modules/first-conversation/assessment.service';
import { BroadcastsController } from './modules/admin/broadcasts.controller';
import { BroadcastsService } from './modules/admin/broadcasts.service';
import { DashboardController } from './modules/admin/dashboard.controller';
import { DashboardService } from './modules/admin/dashboard.service';
import { FinancialAnalyticsController } from './modules/admin/financial-analytics.controller';
import { FinancialAnalyticsService } from './modules/admin/financial-analytics.service';
import { PlatformSettingsController } from './modules/admin/platform-settings.controller';
import { PlatformSettingsService } from './modules/admin/platform-settings.service';

@Module({})
export class AppModule {
  static register(config: AppConfig, clock: Clock): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        MfaController,
        OAuthController,
        PrivacyController,
        UserController,
        RbacController,
        AcademicsController,
        EnrollmentChangesController,
        PublicCatalogController,
        EnrollmentRequestsController,
        ...BILLING_CONTROLLERS,
        SchedulingController,
        TeacherCalendarController,
        ClassroomController,
        SubstitutesController,
        DisputesController,
        ...LEARNING_CONTROLLERS,
        ...AI_CONTROLLERS,
        ...EXAMS_CONTROLLERS,
        ...PCE_CONTROLLERS,
        ...NOTIFICATIONS_CONTROLLERS,
        ...MESSAGING_CONTROLLERS,
        AuditController,
        LearningHistoryController,
        AdmissionsController,
        FirstConversationController,
        FirstConversationAssessmentController,
        PlacementVerificationController,
        AssessmentRagController,
        DashboardController,
        FinancialAnalyticsController,
        PlatformSettingsController,
        BroadcastsController,
        RealtimeController,
      ],
      providers: [
        { provide: AppConfig, useValue: config },
        { provide: Clock, useValue: clock },
        Database,
        RealtimeBusService,
        { provide: ThrottleStore, useClass: PostgresThrottleStore },
        Pagination,
        Idempotency,
        R2StorageService,
        PasswordHasher,
        PasswordResetRepository,
        DefaultPasswordResetEmailDispatcher,
        {
          provide: PASSWORD_RESET_EMAIL_DISPATCHER,
          useExisting: DefaultPasswordResetEmailDispatcher,
        },
        PasswordResetService,
        RbacRepository,
        SessionRepository,
        UserRepository,
        RbacService,
        SessionService,
        MfaService,
        OAuthService,
        CsrfService,
        UserService,
        PrivacyService,
        AcademicsService,
        AcademicsRepository,
        EnrollmentChangesService,
        EnrollmentRequestsService,
        ...BILLING_PROVIDERS,
        AvailabilityService,
        AvailabilityRepository,
        LessonRepository,
        MeetingLinkService,
        ClassroomProvider,
        ClassroomService,
        BookingService,
        RescheduleService,
        LessonSeriesService,
        LessonStateService,
        LessonQueryService,
        RecurringAvailabilityService,
        TeacherCalendarService,
        SubstitutesService,
        DisputesService,
        OverdueLessonEscalationService,
        ...LEARNING_PROVIDERS,
        ...AI_PROVIDERS,
        ...EXAMS_PROVIDERS,
        ...PCE_PROVIDERS,
        ...NOTIFICATIONS_PROVIDERS,
        ...MESSAGING_PROVIDERS,
        AuditService,
        AuditRepository,
        LearningHistoryService,
        LearningHistoryRepository,
        AdmissionsService,
        AiPlacementGeneratorService,
        PlacementSimulators,
        PlacementJobsService,
        PlacementRatersService,
        FirstConversationService,
        FirstConversationAssessmentService,
        PlacementRecommendationService,
        PlacementVerificationService,
        AssessmentRagFeedbackService,
        DashboardService,
        FinancialAnalyticsService,
        PlatformSettingsService,
        BroadcastsService,
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    };
  }
}
