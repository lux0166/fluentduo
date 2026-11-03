export interface paths {
    "/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_live"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_ready"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/csrf": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuthController_token"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sessions/current": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AuthController_logout"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuthController_me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password-changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_changePassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["UserController_list"];
        put?: never;
        post: operations["UserController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["UserController_patch"];
        trace?: never;
    };
    "/api/v1/users/{id}/password-resets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["UserController_reset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/courses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AcademicsController_courses"];
        put?: never;
        post: operations["AcademicsController_createCourse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AcademicsController_enrollments"];
        put?: never;
        post: operations["AcademicsController_createEnrollment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AcademicsController_patchEnrollment"];
        trace?: never;
    };
    "/api/v1/students/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AcademicsController_student"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AcademicsController_patchStudent"];
        trace?: never;
    };
    "/api/v1/teachers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AcademicsController_teachers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-records": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BillingController_list"];
        put?: never;
        post: operations["BillingController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-records/{id}/confirmations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BillingController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-records/{id}/voids": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["BillingController_void"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/credit-ledger": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["BillingController_ledger"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher-availabilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_listAvailability"];
        put?: never;
        post: operations["SchedulingController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher-availabilities/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["SchedulingController_remove"];
        options?: never;
        head?: never;
        patch: operations["SchedulingController_patch"];
        trace?: never;
    };
    "/api/v1/lesson-slots": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_slots"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_list"];
        put?: never;
        post: operations["SchedulingController_book"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/completions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_complete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/meeting-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["SchedulingController_meeting"];
        trace?: never;
    };
    "/api/v1/lessons/{id}/notes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotesController_get"];
        put: operations["NotesController_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assessments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AssessmentsController_list"];
        put?: never;
        post: operations["AssessmentsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assessments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AssessmentsController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AssessmentsController_edit"];
        trace?: never;
    };
    "/api/v1/assessments/{id}/publications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AssessmentsController_publish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assessments/{id}/corrections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AssessmentsController_correct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/learning-plans": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PlansController_list"];
        put?: never;
        post: operations["PlansController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-plans/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["PlansController_edit"];
        trace?: never;
    };
    "/api/v1/learning-plans/{id}/publications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_publish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-plans/{id}/adaptations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_adapt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assignments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AssignmentsController_list"];
        put?: never;
        post: operations["AssignmentsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assignments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AssignmentsController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assignments/{id}/submission": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AssignmentsController_submission"];
        put: operations["AssignmentsController_submit"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/submissions/{id}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AssignmentsController_review"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/progress": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ProgressController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-plans/{id}/stage-progress": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["StageProgressController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-plans/{id}/stage-progress/{itemId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["StageProgressController_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["QualityController_feedback"];
        put?: never;
        post: operations["QualityController_submit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/teaching-quality": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["QualityController_report"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/learning-workspace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningPathController_workspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/goal-evidence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningPathController_evidence"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-plans/{id}/criteria": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningPathController_criteria"];
        put: operations["LearningPathController_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/criterion-observations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningPathController_observe"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/task-recommendations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningPathController_tasks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/plan-recommendations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningPathController_plans"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-recommendations/{id}/decisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningPathController_decide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-criteria/{id}/confirmations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningPathController_confirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/learning-review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningReviewController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/improvement-cycles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ImprovementController_list"];
        put?: never;
        post: operations["ImprovementController_start"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/improvement-cycles/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ImprovementController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/improvement-cycles/{id}/reassessment-candidates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ImprovementController_candidates"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/improvement-cycles/{id}/reassessments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ImprovementController_release"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/improvement-cycles/{id}/conclusions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ImprovementController_conclude"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/improvement-cycles/{id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ImprovementController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/journal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["JournalController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/journal-revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["JournalController_revisions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/agenda-sources": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["JournalController_sources"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/preparation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["JournalController_prepare"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/agenda": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["JournalController_agenda"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/follow-up-actions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["JournalController_action"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/follow-up-actions/{actionId}/completions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["JournalController_complete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/follow-up-actions/{actionId}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["JournalController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ContentController_list"];
        put?: never;
        post: operations["ContentController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-content/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ContentController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["ContentController_edit"];
        trace?: never;
    };
    "/api/v1/learning-content/{id}/publications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ContentController_publish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-content/{id}/retirements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ContentController_retire"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/learning-errors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PracticeController_errors"];
        put?: never;
        post: operations["PracticeController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-errors/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["PracticeController_archive"];
        trace?: never;
    };
    "/api/v1/practice-items/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PracticeController_item"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/practice-items/{id}/attempts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PracticeController_attempt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/today-study-plan": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PracticeController_today"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotificationsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/{id}/reads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["NotificationsController_read"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/audit-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AuditController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/learning-history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningHistoryController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        Problem: {
            type: string;
            title: string;
            status: number;
            code: string;
            instance: string;
            /** Format: uuid */
            trace_id: string;
        };
    };
    responses: {
        /** @description Problem details */
        Problem: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    HealthController_live: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "ok";
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    HealthController_ready: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @enum {string} */
                        status: "ok";
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AuthController_token: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        csrf_token: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AuthController_login: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: email */
                    email: string;
                    password: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        user: {
                            /** Format: uuid */
                            id: string;
                            /** Format: email */
                            email: string;
                            display_name: string;
                            /** @enum {string} */
                            status: "active" | "blocked";
                            must_change_password: boolean;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            roles: ("admin" | "teacher" | "student")[];
                        };
                        csrf_token: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AuthController_logout: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AuthController_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: email */
                        email: string;
                        display_name: string;
                        /** @enum {string} */
                        status: "active" | "blocked";
                        must_change_password: boolean;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        roles: ("admin" | "teacher" | "student")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AuthController_changePassword: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    old_password: string;
                    new_password: string;
                };
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    UserController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                role?: "admin" | "teacher" | "student";
                status?: "active" | "blocked";
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: email */
                            email: string;
                            display_name: string;
                            /** @enum {string} */
                            status: "active" | "blocked";
                            must_change_password: boolean;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            roles: ("admin" | "teacher" | "student")[];
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    UserController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: email */
                    email: string;
                    display_name: string;
                    roles: ("admin" | "teacher" | "student")[];
                    temporary_password: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: email */
                        email: string;
                        display_name: string;
                        /** @enum {string} */
                        status: "active" | "blocked";
                        must_change_password: boolean;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        roles: ("admin" | "teacher" | "student")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    UserController_patch: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    status?: "active" | "blocked";
                    display_name?: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: email */
                        email: string;
                        display_name: string;
                        /** @enum {string} */
                        status: "active" | "blocked";
                        must_change_password: boolean;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        roles: ("admin" | "teacher" | "student")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    UserController_reset: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    temporary_password: string;
                    version: number;
                    reason: string;
                };
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_courses: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                status?: "active" | "inactive";
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            code: string;
                            title: string;
                            package_units: number;
                            price_vnd: number;
                            active: boolean;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_createCourse: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    code: string;
                    title: string;
                    package_units: number;
                    price_vnd: number;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        code: string;
                        title: string;
                        package_units: number;
                        price_vnd: number;
                        active: boolean;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_enrollments: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                q?: string;
                student_id?: string;
                status?: "active" | "paused" | "closed";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** Format: uuid */
                            mentor_id: string;
                            /** Format: uuid */
                            course_id: string;
                            course_title_snapshot: string;
                            package_units_snapshot: number;
                            agreed_price_vnd?: number;
                            /** @enum {string} */
                            status: "active" | "paused" | "closed";
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            student_display_name: string;
                            mentor_display_name: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_createEnrollment: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    student_id: string;
                    /** Format: uuid */
                    mentor_id: string;
                    /** Format: uuid */
                    course_id: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        mentor_id: string;
                        /** Format: uuid */
                        course_id: string;
                        course_title_snapshot: string;
                        package_units_snapshot: number;
                        agreed_price_vnd: number;
                        /** @enum {string} */
                        status: "active" | "paused" | "closed";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_patchEnrollment: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    status?: "active" | "paused" | "closed";
                    /** Format: uuid */
                    mentor_id?: string;
                    version: number;
                    reason: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        mentor_id: string;
                        /** Format: uuid */
                        course_id: string;
                        course_title_snapshot: string;
                        package_units_snapshot: number;
                        agreed_price_vnd: number;
                        /** @enum {string} */
                        status: "active" | "paused" | "closed";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_student: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        user_id: string;
                        display_name: string;
                        contact: string | null;
                        target_description: string;
                        timezone: string;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_patchStudent: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    contact?: string | null;
                    target_description?: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        user_id: string;
                        display_name: string;
                        contact: string | null;
                        target_description: string;
                        timezone: string;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AcademicsController_teachers: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            display_name: string;
                            bio: string;
                            timezone: string;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    BillingController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                enrollment_id?: string;
                q?: string;
                status?: "pending" | "confirmed" | "voided";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            amount_vnd: number;
                            credit_units: number;
                            /** @enum {string} */
                            method: "cash" | "bank_transfer";
                            reference: string;
                            /** @enum {string} */
                            status: "pending" | "confirmed" | "voided";
                            /** Format: uuid */
                            confirmed_by: string | null;
                            /** Format: date-time */
                            confirmed_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            student_display_name: string;
                            course_title_snapshot: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    BillingController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    enrollment_id: string;
                    amount_vnd: number;
                    credit_units: number;
                    /** @enum {string} */
                    method: "cash" | "bank_transfer";
                    reference: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        amount_vnd: number;
                        credit_units: number;
                        /** @enum {string} */
                        method: "cash" | "bank_transfer";
                        reference: string;
                        /** @enum {string} */
                        status: "pending" | "confirmed" | "voided";
                        /** Format: uuid */
                        confirmed_by: string | null;
                        /** Format: date-time */
                        confirmed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    BillingController_confirm: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    reason: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        amount_vnd: number;
                        credit_units: number;
                        /** @enum {string} */
                        method: "cash" | "bank_transfer";
                        reference: string;
                        /** @enum {string} */
                        status: "pending" | "confirmed" | "voided";
                        /** Format: uuid */
                        confirmed_by: string | null;
                        /** Format: date-time */
                        confirmed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    BillingController_void: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    reason: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        amount_vnd: number;
                        credit_units: number;
                        /** @enum {string} */
                        method: "cash" | "bank_transfer";
                        reference: string;
                        /** @enum {string} */
                        status: "pending" | "confirmed" | "voided";
                        /** Format: uuid */
                        confirmed_by: string | null;
                        /** Format: date-time */
                        confirmed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    BillingController_ledger: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string | null;
                            /** Format: uuid */
                            payment_id: string | null;
                            /** @enum {string} */
                            kind: "grant" | "reserve" | "release" | "consume";
                            available_delta: number;
                            reserved_delta: number;
                            consumed_delta: number;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                        totals: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_listAvailability: {
        parameters: {
            query: {
                teacher_id: string;
                from: string;
                to: string;
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            teacher_id: string;
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                            version: number;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    teacher_id: string;
                    /** Format: date-time */
                    starts_at: string;
                    /** Format: date-time */
                    ends_at: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_remove: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                };
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_patch: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date-time */
                    starts_at: string;
                    /** Format: date-time */
                    ends_at: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_slots: {
        parameters: {
            query: {
                teacher_id: string;
                from: string;
                to: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                    }[];
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_list: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                from: string;
                to: string;
                status?: "scheduled" | "completed" | "no_show" | "cancelled";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** Format: uuid */
                            teacher_id: string;
                            /** Format: uuid */
                            availability_id: string;
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                            /** @enum {string} */
                            status: "scheduled" | "completed" | "no_show" | "cancelled";
                            /** Format: uri */
                            meeting_url: string | null;
                            /** @enum {string|null} */
                            cancellation_policy: "refundable" | "late" | null;
                            cancellation_reason: string | null;
                            /** Format: date-time */
                            cancelled_at: string | null;
                            /** Format: date-time */
                            ended_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            student_display_name: string;
                            teacher_display_name: string;
                            course_title: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_book: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    enrollment_id: string;
                    /** Format: uuid */
                    availability_id: string;
                    /** Format: date-time */
                    starts_at: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        /** @enum {string} */
                        status: "scheduled" | "completed" | "no_show" | "cancelled";
                        /** Format: uri */
                        meeting_url: string | null;
                        /** @enum {string|null} */
                        cancellation_policy: "refundable" | "late" | null;
                        cancellation_reason: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
                        /** Format: date-time */
                        ended_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        /** @enum {string} */
                        status: "scheduled" | "completed" | "no_show" | "cancelled";
                        /** Format: uri */
                        meeting_url: string | null;
                        /** @enum {string|null} */
                        cancellation_policy: "refundable" | "late" | null;
                        cancellation_reason: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
                        /** Format: date-time */
                        ended_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name: string;
                        teacher_display_name: string;
                        course_title: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_cancel: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                    version: number;
                    /** @default false */
                    accept_late_charge?: boolean;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        /** @enum {string} */
                        status: "scheduled" | "completed" | "no_show" | "cancelled";
                        /** Format: uri */
                        meeting_url: string | null;
                        /** @enum {string|null} */
                        cancellation_policy: "refundable" | "late" | null;
                        cancellation_reason: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
                        /** Format: date-time */
                        ended_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_complete: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    attendance: "attended" | "no_show";
                    summary: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        /** @enum {string} */
                        status: "scheduled" | "completed" | "no_show" | "cancelled";
                        /** Format: uri */
                        meeting_url: string | null;
                        /** @enum {string|null} */
                        cancellation_policy: "refundable" | "late" | null;
                        cancellation_reason: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
                        /** Format: date-time */
                        ended_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    SchedulingController_meeting: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uri */
                    meeting_url: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                        /** @enum {string} */
                        status: "scheduled" | "completed" | "no_show" | "cancelled";
                        /** Format: uri */
                        meeting_url: string | null;
                        /** @enum {string|null} */
                        cancellation_policy: "refundable" | "late" | null;
                        cancellation_reason: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
                        /** Format: date-time */
                        ended_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    NotesController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        lesson_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        summary: string;
                        strengths: string;
                        improvements: string;
                        version: number;
                        /** Format: date-time */
                        updated_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    NotesController_put: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    summary: string;
                    /** @default  */
                    strengths?: string;
                    /** @default  */
                    improvements?: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        lesson_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        summary: string;
                        strengths: string;
                        improvements: string;
                        version: number;
                        /** Format: date-time */
                        updated_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssessmentsController_list: {
        parameters: {
            query: {
                enrollment_id: string;
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            lesson_id: string | null;
                            /** Format: uuid */
                            assessor_id: string;
                            rubric_version: string;
                            /** @enum {string} */
                            status: "draft" | "published";
                            /** Format: date-time */
                            assessed_at: string;
                            /** Format: date-time */
                            published_at: string | null;
                            /** Format: uuid */
                            supersedes_id: string | null;
                            correction_reason: string | null;
                            comment: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            scores: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                score: number;
                                rationale: string;
                            }[];
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssessmentsController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    enrollment_id: string;
                    /** Format: uuid */
                    lesson_id?: string;
                    /** @enum {string} */
                    rubric_version: "internal-v1";
                    scores: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        score: number;
                        /** @default  */
                        rationale?: string;
                    }[];
                    /** @default  */
                    comment?: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        assessor_id: string;
                        rubric_version: string;
                        /** @enum {string} */
                        status: "draft" | "published";
                        /** Format: date-time */
                        assessed_at: string;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: uuid */
                        supersedes_id: string | null;
                        correction_reason: string | null;
                        comment: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        scores: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            score: number;
                            rationale: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssessmentsController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        assessor_id: string;
                        rubric_version: string;
                        /** @enum {string} */
                        status: "draft" | "published";
                        /** Format: date-time */
                        assessed_at: string;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: uuid */
                        supersedes_id: string | null;
                        correction_reason: string | null;
                        comment: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        scores: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            score: number;
                            rationale: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssessmentsController_edit: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    scores: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        score: number;
                        /** @default  */
                        rationale?: string;
                    }[];
                    /** @default  */
                    comment?: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        assessor_id: string;
                        rubric_version: string;
                        /** @enum {string} */
                        status: "draft" | "published";
                        /** Format: date-time */
                        assessed_at: string;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: uuid */
                        supersedes_id: string | null;
                        correction_reason: string | null;
                        comment: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        scores: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            score: number;
                            rationale: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssessmentsController_publish: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        assessor_id: string;
                        rubric_version: string;
                        /** @enum {string} */
                        status: "draft" | "published";
                        /** Format: date-time */
                        assessed_at: string;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: uuid */
                        supersedes_id: string | null;
                        correction_reason: string | null;
                        comment: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        scores: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            score: number;
                            rationale: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssessmentsController_correct: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                    scores: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        score: number;
                        /** @default  */
                        rationale?: string;
                    }[];
                    /** @default  */
                    comment?: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        assessor_id: string;
                        rubric_version: string;
                        /** @enum {string} */
                        status: "draft" | "published";
                        /** Format: date-time */
                        assessed_at: string;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: uuid */
                        supersedes_id: string | null;
                        correction_reason: string | null;
                        comment: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        scores: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            score: number;
                            rationale: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PlansController_list: {
        parameters: {
            query?: {
                status?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        author_id: string;
                        revision: number;
                        goal: string;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: date-time */
                        created_at: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                        }[];
                    }[];
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PlansController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    goal: string;
                    items: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        objective: string;
                        /** @default null */
                        target_score?: number | null;
                        /**
                         * Format: date
                         * @default null
                         */
                        target_date?: string | null;
                    }[];
                    /** Format: uuid */
                    base_plan_id: string | null;
                    base_version: number;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        author_id: string;
                        revision: number;
                        goal: string;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: date-time */
                        created_at: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PlansController_edit: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    goal: string;
                    items: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        objective: string;
                        /** @default null */
                        target_score?: number | null;
                        /**
                         * Format: date
                         * @default null
                         */
                        target_date?: string | null;
                    }[];
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        author_id: string;
                        revision: number;
                        goal: string;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: date-time */
                        created_at: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PlansController_publish: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        author_id: string;
                        revision: number;
                        goal: string;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: date-time */
                        created_at: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PlansController_adapt: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    base_plan_id: string;
                    base_version: number;
                    shift_days: number;
                    reason: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        author_id: string;
                        revision: number;
                        goal: string;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        published_at: string | null;
                        /** Format: date-time */
                        created_at: string;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssignmentsController_list: {
        parameters: {
            query: {
                enrollment_id: string;
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            lesson_id: string | null;
                            /** Format: uuid */
                            teacher_id: string;
                            title: string;
                            instructions: string;
                            /** Format: date-time */
                            due_at: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssignmentsController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    enrollment_id: string;
                    /** Format: uuid */
                    lesson_id?: string;
                    title: string;
                    instructions: string;
                    /** Format: date-time */
                    due_at: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        teacher_id: string;
                        title: string;
                        instructions: string;
                        /** Format: date-time */
                        due_at: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssignmentsController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        teacher_id: string;
                        title: string;
                        instructions: string;
                        /** Format: date-time */
                        due_at: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssignmentsController_submission: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        assignment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        answer_text: string;
                        /** Format: uri */
                        answer_url: string | null;
                        /** Format: date-time */
                        submitted_at: string;
                        /** Format: uuid */
                        reviewer_id: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        score: number | null;
                        feedback: string | null;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssignmentsController_submit: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    answer_text: string;
                    /**
                     * Format: uri
                     * @default null
                     */
                    answer_url?: string | null;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        assignment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        answer_text: string;
                        /** Format: uri */
                        answer_url: string | null;
                        /** Format: date-time */
                        submitted_at: string;
                        /** Format: uuid */
                        reviewer_id: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        score: number | null;
                        feedback: string | null;
                        version: number;
                    };
                };
            };
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        assignment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        answer_text: string;
                        /** Format: uri */
                        answer_url: string | null;
                        /** Format: date-time */
                        submitted_at: string;
                        /** Format: uuid */
                        reviewer_id: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        score: number | null;
                        feedback: string | null;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AssignmentsController_review: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    score: number;
                    feedback: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        assignment_id: string;
                        /** Format: uuid */
                        student_id: string;
                        answer_text: string;
                        /** Format: uri */
                        answer_url: string | null;
                        /** Format: date-time */
                        submitted_at: string;
                        /** Format: uuid */
                        reviewer_id: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        score: number | null;
                        feedback: string | null;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ProgressController_get: {
        parameters: {
            query?: {
                rubric_version?: "internal-v1";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        enrollment_id: string;
                        rubric_version: string;
                        baseline: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            assessed_at: string;
                            scores: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                score: number;
                                rationale: string;
                            }[];
                        } | null;
                        latest: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            assessed_at: string;
                            scores: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                score: number;
                                rationale: string;
                            }[];
                        } | null;
                        comparison_available: boolean;
                        skills: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            baseline: number | null;
                            latest: number | null;
                            delta: number | null;
                        }[];
                        lessons: {
                            completed: number;
                            no_show: number;
                            cancelled: number;
                            scheduled: number;
                        };
                        assignments: {
                            assigned: number;
                            submitted: number;
                            reviewed: number;
                        };
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    StageProgressController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        plan_id: string;
                        /** Format: date */
                        as_of_date: string;
                        /** @enum {string} */
                        timezone: "Asia/Ho_Chi_Minh";
                        items: {
                            /** Format: uuid */
                            item_id: string;
                            /** @enum {string} */
                            status: "not_started" | "in_progress" | "completed";
                            reason: string;
                            /** Format: uuid */
                            updated_by: string | null;
                            /** Format: date-time */
                            updated_at: string | null;
                            version: number;
                            sequence_no: number;
                            objective: string;
                            /** Format: date */
                            target_date: string | null;
                            overdue: boolean;
                        }[];
                        summary: {
                            total: number;
                            completed: number;
                            in_progress: number;
                            not_started: number;
                            overdue: number;
                            completion_percent: number;
                        };
                        /** @enum {string} */
                        recommendation: "review_pace" | "continue_plan" | "review_goals";
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    StageProgressController_put: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    status: "not_started" | "in_progress" | "completed";
                    reason: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        item_id: string;
                        /** @enum {string} */
                        status: "not_started" | "in_progress" | "completed";
                        reason: string;
                        /** Format: uuid */
                        updated_by: string | null;
                        /** Format: date-time */
                        updated_at: string | null;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    QualityController_feedback: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        lesson_id: string;
                        satisfaction: number;
                        content_fit: number;
                        comment: string;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    QualityController_submit: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    satisfaction: number;
                    content_fit: number;
                    /** @default  */
                    comment?: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        lesson_id: string;
                        satisfaction: number;
                        content_fit: number;
                        comment: string;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    QualityController_report: {
        parameters: {
            query: {
                teacher_id: string;
                from: string;
                to: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: date-time */
                        from: string;
                        /** Format: date-time */
                        to: string;
                        /** Format: date-time */
                        as_of: string;
                        /** @enum {number} */
                        minimum_feedback_count: 3;
                        lessons: {
                            completed: number;
                            no_show: number;
                            cancelled: number;
                            pending_overdue: number;
                        };
                        completion_rate: number | null;
                        feedback_count: number;
                        feedback_rate: number | null;
                        average_satisfaction: number | null;
                        average_content_fit: number | null;
                        insufficient_data: boolean;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_workspace: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        enrollment_id: string;
                        plan: {
                            /** Format: uuid */
                            id: string;
                            version: number;
                            goal: string;
                            /** @enum {string} */
                            status: "draft" | "published" | "retired";
                        } | null;
                        criteria: {
                            /** Format: uuid */
                            id: string;
                            competency_code: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            label: string;
                            /** @enum {string} */
                            state: "not_observed" | "needs_practice" | "with_support" | "independent";
                            observations: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                            achieved: boolean;
                            ready_for_review: boolean;
                            /** @enum {string} */
                            decision_state: "none" | "confirmed" | "stale";
                        }[];
                        recommendations: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            kind: "task" | "plan";
                            /** @enum {string} */
                            status: "pending" | "approved" | "rejected";
                            /** Format: uuid */
                            criterion_id: string | null;
                            /** Format: uuid */
                            content_id: string | null;
                            reason_code: string;
                            evidence_snapshot: {
                                /** @enum {string} */
                                kind: "observation" | "practice_attempt" | "plan";
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                source_id?: string;
                                source_version?: number;
                                outcome?: string;
                            }[];
                            proposed_items: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                /** @default null */
                                target_score: number | null;
                                /**
                                 * Format: date
                                 * @default null
                                 */
                                target_date: string | null;
                            }[];
                            version: number;
                            /** Format: uuid */
                            assignment_id: string | null;
                            /** Format: uuid */
                            draft_plan_id: string | null;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        /** @enum {string} */
                        policy_version: "learning-v1";
                        /** @enum {number} */
                        observation_history_limit: 20;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_evidence: {
        parameters: {
            query?: {
                plan_id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        enrollment_id: string;
                        plan: {
                            /** Format: uuid */
                            id: string;
                            version: number;
                            goal: string;
                            /** @enum {string} */
                            status: "draft" | "published" | "retired";
                        } | null;
                        criteria: {
                            /** Format: uuid */
                            id: string;
                            competency_code: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            label: string;
                            /** @enum {string} */
                            state: "not_observed" | "needs_practice" | "with_support" | "independent";
                            observations: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                            achieved: boolean;
                            ready_for_review: boolean;
                            /** @enum {string} */
                            decision_state: "none" | "confirmed" | "stale";
                        }[];
                        recommendations: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            kind: "task" | "plan";
                            /** @enum {string} */
                            status: "pending" | "approved" | "rejected";
                            /** Format: uuid */
                            criterion_id: string | null;
                            /** Format: uuid */
                            content_id: string | null;
                            reason_code: string;
                            evidence_snapshot: {
                                /** @enum {string} */
                                kind: "observation" | "practice_attempt" | "plan";
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                source_id?: string;
                                source_version?: number;
                                outcome?: string;
                            }[];
                            proposed_items: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                /** @default null */
                                target_score: number | null;
                                /**
                                 * Format: date
                                 * @default null
                                 */
                                target_date: string | null;
                            }[];
                            version: number;
                            /** Format: uuid */
                            assignment_id: string | null;
                            /** Format: uuid */
                            draft_plan_id: string | null;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        /** @enum {string} */
                        policy_version: "learning-v1";
                        /** @enum {number} */
                        observation_history_limit: 20;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_criteria: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        version: number;
                        criteria: {
                            /** Format: uuid */
                            id: string;
                            competency_code: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            label: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_put: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    criteria: {
                        competency_code: string;
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        label: string;
                    }[];
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        version: number;
                        criteria: {
                            /** Format: uuid */
                            id: string;
                            competency_code: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            label: string;
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_observe: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    criterion_id: string;
                    /** @enum {string} */
                    source_kind: "submission" | "assessment";
                    /** Format: uuid */
                    source_id: string;
                    source_version: number;
                    /** @enum {string} */
                    outcome: "needs_practice" | "with_support" | "independent";
                    reason: string;
                    /** Format: uuid */
                    supersedes_id?: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_tasks: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": Record<string, never>;
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            kind: "task" | "plan";
                            /** @enum {string} */
                            status: "pending" | "approved" | "rejected";
                            /** Format: uuid */
                            criterion_id: string | null;
                            /** Format: uuid */
                            content_id: string | null;
                            reason_code: string;
                            evidence_snapshot: {
                                /** @enum {string} */
                                kind: "observation" | "practice_attempt" | "plan";
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                source_id?: string;
                                source_version?: number;
                                outcome?: string;
                            }[];
                            proposed_items: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                /** @default null */
                                target_score: number | null;
                                /**
                                 * Format: date
                                 * @default null
                                 */
                                target_date: string | null;
                            }[];
                            version: number;
                            /** Format: uuid */
                            assignment_id: string | null;
                            /** Format: uuid */
                            draft_plan_id: string | null;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        /** @enum {string|null} */
                        reason_code: "no_matching_content" | "not_configured" | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_plans: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": Record<string, never>;
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** @enum {string} */
                        kind: "task" | "plan";
                        /** @enum {string} */
                        status: "pending" | "approved" | "rejected";
                        /** Format: uuid */
                        criterion_id: string | null;
                        /** Format: uuid */
                        content_id: string | null;
                        reason_code: string;
                        evidence_snapshot: {
                            /** @enum {string} */
                            kind: "observation" | "practice_attempt" | "plan";
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            source_id?: string;
                            source_version?: number;
                            outcome?: string;
                        }[];
                        proposed_items: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** @default null */
                            target_score: number | null;
                            /**
                             * Format: date
                             * @default null
                             */
                            target_date: string | null;
                        }[];
                        version: number;
                        /** Format: uuid */
                        assignment_id: string | null;
                        /** Format: uuid */
                        draft_plan_id: string | null;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_decide: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    /** @enum {string} */
                    decision: "approve" | "reject";
                    reason: string;
                    /** Format: date-time */
                    due_at?: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** @enum {string} */
                        status: "approved" | "rejected";
                        /** Format: uuid */
                        assignment_id: string | null;
                        /** Format: uuid */
                        draft_plan_id: string | null;
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningPathController_confirm: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    observation_ids: string[];
                    reason: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningReviewController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: date-time */
                        as_of: string;
                        /** @enum {string} */
                        policy_version: "learning-review-v1";
                        plan: {
                            /** Format: uuid */
                            id: string;
                            goal: string;
                            revision: number;
                            version: number;
                        } | null;
                        progress: {
                            /** Format: uuid */
                            enrollment_id: string;
                            rubric_version: string;
                            baseline: {
                                /** Format: uuid */
                                id: string;
                                /** Format: date-time */
                                assessed_at: string;
                                scores: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    score: number;
                                    rationale: string;
                                }[];
                            } | null;
                            latest: {
                                /** Format: uuid */
                                id: string;
                                /** Format: date-time */
                                assessed_at: string;
                                scores: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    score: number;
                                    rationale: string;
                                }[];
                            } | null;
                            comparison_available: boolean;
                            skills: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                baseline: number | null;
                                latest: number | null;
                                delta: number | null;
                            }[];
                            lessons: {
                                completed: number;
                                no_show: number;
                                cancelled: number;
                                scheduled: number;
                            };
                            assignments: {
                                assigned: number;
                                submitted: number;
                                reviewed: number;
                            };
                        };
                        stages: {
                            /** Format: uuid */
                            plan_id: string;
                            /** Format: date */
                            as_of_date: string;
                            /** @enum {string} */
                            timezone: "Asia/Ho_Chi_Minh";
                            items: {
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                status: "not_started" | "in_progress" | "completed";
                                reason: string;
                                /** Format: uuid */
                                updated_by: string | null;
                                /** Format: date-time */
                                updated_at: string | null;
                                version: number;
                                sequence_no: number;
                                objective: string;
                                /** Format: date */
                                target_date: string | null;
                                overdue: boolean;
                            }[];
                            summary: {
                                total: number;
                                completed: number;
                                in_progress: number;
                                not_started: number;
                                overdue: number;
                                completion_percent: number;
                            };
                            /** @enum {string} */
                            recommendation: "review_pace" | "continue_plan" | "review_goals";
                        } | null;
                        criteria_summary: {
                            total: number;
                            not_observed: number;
                            needs_practice: number;
                            with_support: number;
                            independent: number;
                            confirmed: number;
                            ready_for_review: number;
                            stale: number;
                        };
                        workload: {
                            overdue_assignments: number;
                            awaiting_review: number;
                            due_reviews: number;
                        };
                        attention: {
                            /** @enum {string} */
                            code: "plan_not_published" | "assessment_baseline_missing" | "assessment_comparison_missing" | "evidence_stale" | "overdue_assignments" | "stages_overdue" | "reviews_due" | "awaiting_review" | "criteria_ready" | "skill_score_declined";
                            count: number;
                            resource_ids: string[];
                        }[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            plan_id: string;
                            /** Format: uuid */
                            criterion_id: string;
                            criterion_label: string;
                            competency_code: string;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            version: number;
                            /** @enum {string} */
                            policy_version: "improvement-v1";
                            /** @enum {string} */
                            status: "practicing" | "reassessing" | "concluded" | "cancelled";
                            baseline: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            };
                            tasks: {
                                /** @enum {string} */
                                phase: "practice" | "reassessment";
                                /** Format: uuid */
                                assignment_id: string;
                                /** Format: uuid */
                                content_id: string;
                                title: string;
                                /** Format: date-time */
                                due_at: string;
                                /** Format: uuid */
                                submission_id: string | null;
                                submission_version: number | null;
                                reviewed: boolean;
                            }[];
                            closure: {
                                /** @enum {string} */
                                result: "improved" | "not_improved" | "cancelled";
                                reason: string;
                                /** Format: date-time */
                                created_at: string;
                                /** Format: uuid */
                                mentor_id: string;
                                after: {
                                    /** Format: uuid */
                                    id: string;
                                    /** @enum {string} */
                                    outcome: "needs_practice" | "with_support" | "independent";
                                    reason: string;
                                    /** @enum {string} */
                                    source_kind: "submission" | "assessment";
                                    /** Format: uuid */
                                    source_id: string;
                                    source_version: number;
                                    valid: boolean;
                                    /** Format: date-time */
                                    created_at: string;
                                } | null;
                            } | null;
                            stale_reasons: ("baseline_changed" | "plan_not_current" | "practice_changed" | "reassessment_changed")[];
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_start: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    baseline_observation_id: string;
                    /** Format: uuid */
                    practice_content_id: string;
                    /** Format: date-time */
                    due_at: string;
                    reason: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        plan_id: string;
                        /** Format: uuid */
                        criterion_id: string;
                        criterion_label: string;
                        competency_code: string;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        version: number;
                        /** @enum {string} */
                        policy_version: "improvement-v1";
                        /** @enum {string} */
                        status: "practicing" | "reassessing" | "concluded" | "cancelled";
                        baseline: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            outcome: "needs_practice" | "with_support" | "independent";
                            reason: string;
                            /** @enum {string} */
                            source_kind: "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            valid: boolean;
                            /** Format: date-time */
                            created_at: string;
                        };
                        tasks: {
                            /** @enum {string} */
                            phase: "practice" | "reassessment";
                            /** Format: uuid */
                            assignment_id: string;
                            /** Format: uuid */
                            content_id: string;
                            title: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: uuid */
                            submission_id: string | null;
                            submission_version: number | null;
                            reviewed: boolean;
                        }[];
                        closure: {
                            /** @enum {string} */
                            result: "improved" | "not_improved" | "cancelled";
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            mentor_id: string;
                            after: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                        } | null;
                        stale_reasons: ("baseline_changed" | "plan_not_current" | "practice_changed" | "reassessment_changed")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        plan_id: string;
                        /** Format: uuid */
                        criterion_id: string;
                        criterion_label: string;
                        competency_code: string;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        version: number;
                        /** @enum {string} */
                        policy_version: "improvement-v1";
                        /** @enum {string} */
                        status: "practicing" | "reassessing" | "concluded" | "cancelled";
                        baseline: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            outcome: "needs_practice" | "with_support" | "independent";
                            reason: string;
                            /** @enum {string} */
                            source_kind: "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            valid: boolean;
                            /** Format: date-time */
                            created_at: string;
                        };
                        tasks: {
                            /** @enum {string} */
                            phase: "practice" | "reassessment";
                            /** Format: uuid */
                            assignment_id: string;
                            /** Format: uuid */
                            content_id: string;
                            title: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: uuid */
                            submission_id: string | null;
                            submission_version: number | null;
                            reviewed: boolean;
                        }[];
                        closure: {
                            /** @enum {string} */
                            result: "improved" | "not_improved" | "cancelled";
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            mentor_id: string;
                            after: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                        } | null;
                        stale_reasons: ("baseline_changed" | "plan_not_current" | "practice_changed" | "reassessment_changed")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_candidates: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            title: string;
                            prompt: string;
                            options: string[];
                            estimated_minutes: number;
                            version: number;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_release: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    /** Format: uuid */
                    content_id: string;
                    /** Format: date-time */
                    due_at: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        plan_id: string;
                        /** Format: uuid */
                        criterion_id: string;
                        criterion_label: string;
                        competency_code: string;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        version: number;
                        /** @enum {string} */
                        policy_version: "improvement-v1";
                        /** @enum {string} */
                        status: "practicing" | "reassessing" | "concluded" | "cancelled";
                        baseline: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            outcome: "needs_practice" | "with_support" | "independent";
                            reason: string;
                            /** @enum {string} */
                            source_kind: "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            valid: boolean;
                            /** Format: date-time */
                            created_at: string;
                        };
                        tasks: {
                            /** @enum {string} */
                            phase: "practice" | "reassessment";
                            /** Format: uuid */
                            assignment_id: string;
                            /** Format: uuid */
                            content_id: string;
                            title: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: uuid */
                            submission_id: string | null;
                            submission_version: number | null;
                            reviewed: boolean;
                        }[];
                        closure: {
                            /** @enum {string} */
                            result: "improved" | "not_improved" | "cancelled";
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            mentor_id: string;
                            after: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                        } | null;
                        stale_reasons: ("baseline_changed" | "plan_not_current" | "practice_changed" | "reassessment_changed")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_conclude: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    /** Format: uuid */
                    after_observation_id: string;
                    /** @enum {string} */
                    result: "improved" | "not_improved";
                    reason: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        plan_id: string;
                        /** Format: uuid */
                        criterion_id: string;
                        criterion_label: string;
                        competency_code: string;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        version: number;
                        /** @enum {string} */
                        policy_version: "improvement-v1";
                        /** @enum {string} */
                        status: "practicing" | "reassessing" | "concluded" | "cancelled";
                        baseline: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            outcome: "needs_practice" | "with_support" | "independent";
                            reason: string;
                            /** @enum {string} */
                            source_kind: "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            valid: boolean;
                            /** Format: date-time */
                            created_at: string;
                        };
                        tasks: {
                            /** @enum {string} */
                            phase: "practice" | "reassessment";
                            /** Format: uuid */
                            assignment_id: string;
                            /** Format: uuid */
                            content_id: string;
                            title: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: uuid */
                            submission_id: string | null;
                            submission_version: number | null;
                            reviewed: boolean;
                        }[];
                        closure: {
                            /** @enum {string} */
                            result: "improved" | "not_improved" | "cancelled";
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            mentor_id: string;
                            after: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                        } | null;
                        stale_reasons: ("baseline_changed" | "plan_not_current" | "practice_changed" | "reassessment_changed")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ImprovementController_cancel: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    reason: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        plan_id: string;
                        /** Format: uuid */
                        criterion_id: string;
                        criterion_label: string;
                        competency_code: string;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        version: number;
                        /** @enum {string} */
                        policy_version: "improvement-v1";
                        /** @enum {string} */
                        status: "practicing" | "reassessing" | "concluded" | "cancelled";
                        baseline: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            outcome: "needs_practice" | "with_support" | "independent";
                            reason: string;
                            /** @enum {string} */
                            source_kind: "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            valid: boolean;
                            /** Format: date-time */
                            created_at: string;
                        };
                        tasks: {
                            /** @enum {string} */
                            phase: "practice" | "reassessment";
                            /** Format: uuid */
                            assignment_id: string;
                            /** Format: uuid */
                            content_id: string;
                            title: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: uuid */
                            submission_id: string | null;
                            submission_version: number | null;
                            reviewed: boolean;
                        }[];
                        closure: {
                            /** @enum {string} */
                            result: "improved" | "not_improved" | "cancelled";
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            mentor_id: string;
                            after: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                outcome: "needs_practice" | "with_support" | "independent";
                                reason: string;
                                /** @enum {string} */
                                source_kind: "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                source_version: number;
                                valid: boolean;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                        } | null;
                        stale_reasons: ("baseline_changed" | "plan_not_current" | "practice_changed" | "reassessment_changed")[];
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        lesson_id: string;
                        preparation: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            needs_help_with: string;
                            desired_outcome: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        agenda: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            focus: string;
                            preparation_version: number | null;
                            sources: {
                                /** @enum {string} */
                                kind: "criterion" | "error" | "assignment";
                                /** Format: uuid */
                                id: string;
                                version: number;
                                label: string;
                                is_current: boolean;
                            }[];
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        preparation_used: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            needs_help_with: string;
                            desired_outcome: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        preparation_changed: boolean;
                        follow_up_actions: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            owner_role: "student" | "teacher";
                            /** Format: uuid */
                            assignee_id: string;
                            task: string;
                            /** Format: date-time */
                            due_at: string;
                            /** @enum {string} */
                            status: "open" | "completed" | "cancelled";
                            result_text: string | null;
                            cancellation_reason: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            closed_at: string | null;
                            overdue: boolean;
                            can_complete: boolean;
                            can_cancel: boolean;
                        }[];
                        can_prepare: boolean;
                        can_set_agenda: boolean;
                        can_create_follow_up: boolean;
                        can_link_learning_sources: boolean;
                        /** Format: date-time */
                        server_time: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_revisions: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                kind: "preparation" | "agenda";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: ({
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            needs_help_with: string;
                            desired_outcome: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** @enum {string} */
                            kind: "preparation";
                        } | {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            focus: string;
                            preparation_version: number | null;
                            sources: {
                                /** @enum {string} */
                                kind: "criterion" | "error" | "assignment";
                                /** Format: uuid */
                                id: string;
                                version: number;
                                label: string;
                                is_current: boolean;
                            }[];
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** @enum {string} */
                            kind: "agenda";
                        })[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_sources: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                kind: "criterion" | "error" | "assignment";
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** @enum {string} */
                            kind: "criterion" | "error" | "assignment";
                            /** Format: uuid */
                            id: string;
                            version: number;
                            label: string;
                            is_current: boolean;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_prepare: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    needs_help_with: string;
                    desired_outcome: string;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        lesson_id: string;
                        needs_help_with: string;
                        desired_outcome: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_agenda: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    focus: string;
                    preparation_version: number | null;
                    sources: {
                        /** @enum {string} */
                        kind: "criterion" | "error" | "assignment";
                        /** Format: uuid */
                        id: string;
                        version: number;
                    }[];
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        lesson_id: string;
                        focus: string;
                        preparation_version: number | null;
                        sources: {
                            /** @enum {string} */
                            kind: "criterion" | "error" | "assignment";
                            /** Format: uuid */
                            id: string;
                            version: number;
                            label: string;
                            is_current: boolean;
                        }[];
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_action: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    owner_role: "student" | "teacher";
                    task: string;
                    /** Format: date-time */
                    due_at: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        lesson_id: string;
                        sequence_no: number;
                        /** @enum {string} */
                        owner_role: "student" | "teacher";
                        /** Format: uuid */
                        assignee_id: string;
                        task: string;
                        /** Format: date-time */
                        due_at: string;
                        /** @enum {string} */
                        status: "open" | "completed" | "cancelled";
                        result_text: string | null;
                        cancellation_reason: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        closed_at: string | null;
                        overdue: boolean;
                        can_complete: boolean;
                        can_cancel: boolean;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_complete: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    result_text: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        lesson_id: string;
                        sequence_no: number;
                        /** @enum {string} */
                        owner_role: "student" | "teacher";
                        /** Format: uuid */
                        assignee_id: string;
                        task: string;
                        /** Format: date-time */
                        due_at: string;
                        /** @enum {string} */
                        status: "open" | "completed" | "cancelled";
                        result_text: string | null;
                        cancellation_reason: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        closed_at: string | null;
                        overdue: boolean;
                        can_complete: boolean;
                        can_cancel: boolean;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    JournalController_cancel: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    reason: string;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        lesson_id: string;
                        sequence_no: number;
                        /** @enum {string} */
                        owner_role: "student" | "teacher";
                        /** Format: uuid */
                        assignee_id: string;
                        task: string;
                        /** Format: date-time */
                        due_at: string;
                        /** @enum {string} */
                        status: "open" | "completed" | "cancelled";
                        result_text: string | null;
                        cancellation_reason: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        closed_at: string | null;
                        overdue: boolean;
                        can_complete: boolean;
                        can_cancel: boolean;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ContentController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                competency_code?: string;
                q?: string;
                status?: "draft" | "published" | "retired";
                support_level?: "diagnostic" | "guided" | "independent";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            author_id: string;
                            competency_code: string;
                            title: string;
                            prompt: string;
                            options: string[];
                            correct_index: number | null;
                            explanation: string | null;
                            /** @enum {string} */
                            support_level: "diagnostic" | "guided" | "independent";
                            estimated_minutes: number;
                            /** @enum {string} */
                            status: "draft" | "published" | "retired";
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ContentController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    competency_code: string;
                    title: string;
                    prompt: string;
                    options: string[];
                    correct_index: number;
                    explanation: string;
                    /** @enum {string} */
                    support_level: "diagnostic" | "guided" | "independent";
                    estimated_minutes: number;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        author_id: string;
                        competency_code: string;
                        title: string;
                        prompt: string;
                        options: string[];
                        correct_index: number | null;
                        explanation: string | null;
                        /** @enum {string} */
                        support_level: "diagnostic" | "guided" | "independent";
                        estimated_minutes: number;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ContentController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        author_id: string;
                        competency_code: string;
                        title: string;
                        prompt: string;
                        options: string[];
                        correct_index: number | null;
                        explanation: string | null;
                        /** @enum {string} */
                        support_level: "diagnostic" | "guided" | "independent";
                        estimated_minutes: number;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ContentController_edit: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    competency_code: string;
                    title: string;
                    prompt: string;
                    options: string[];
                    correct_index: number;
                    explanation: string;
                    /** @enum {string} */
                    support_level: "diagnostic" | "guided" | "independent";
                    estimated_minutes: number;
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        author_id: string;
                        competency_code: string;
                        title: string;
                        prompt: string;
                        options: string[];
                        correct_index: number | null;
                        explanation: string | null;
                        /** @enum {string} */
                        support_level: "diagnostic" | "guided" | "independent";
                        estimated_minutes: number;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ContentController_publish: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        author_id: string;
                        competency_code: string;
                        title: string;
                        prompt: string;
                        options: string[];
                        correct_index: number | null;
                        explanation: string | null;
                        /** @enum {string} */
                        support_level: "diagnostic" | "guided" | "independent";
                        estimated_minutes: number;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    ContentController_retire: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        author_id: string;
                        competency_code: string;
                        title: string;
                        prompt: string;
                        options: string[];
                        correct_index: number | null;
                        explanation: string | null;
                        /** @enum {string} */
                        support_level: "diagnostic" | "guided" | "independent";
                        estimated_minutes: number;
                        /** @enum {string} */
                        status: "draft" | "published" | "retired";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PracticeController_errors: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            source_kind: "submission" | "lesson";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            competency_code: string;
                            excerpt: string;
                            correction: string;
                            /** @enum {string} */
                            status: "active" | "archived";
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            source_valid: boolean;
                            /** Format: uuid */
                            item_id: string;
                            /** Format: uuid */
                            content_id: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PracticeController_create: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    source_kind: "submission" | "lesson";
                    /** Format: uuid */
                    source_id: string;
                    source_version: number;
                    competency_code: string;
                    excerpt: string;
                    correction: string;
                    /** Format: uuid */
                    content_id: string;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        item_id: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PracticeController_archive: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    /** @enum {string} */
                    status: "archived";
                };
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        /** @enum {string} */
                        status: "archived";
                        version: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PracticeController_item: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        prompt: string;
                        options: string[];
                        title: string;
                        estimated_minutes: number;
                        source_valid: boolean;
                        latest_attempt: {
                            /** Format: uuid */
                            id: string;
                            correct: boolean;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        /** Format: date-time */
                        next_due_at: string;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PracticeController_attempt: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    answer_index: number;
                };
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        id: string;
                        correct: boolean;
                        explanation: string;
                        /** Format: date-time */
                        next_due_at: string;
                        stage: number;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    PracticeController_today: {
        parameters: {
            query?: {
                budget_minutes?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        assignments: {
                            /** Format: uuid */
                            assignment_id: string;
                            title: string;
                            estimated_minutes: number;
                            /** Format: date-time */
                            due_at: string;
                            /** @enum {string} */
                            reason_code: "assigned_goal_task";
                        }[];
                        items: {
                            /** Format: uuid */
                            item_id: string;
                            title: string;
                            estimated_minutes: number;
                            /** Format: date-time */
                            next_due_at: string;
                            /** @enum {string} */
                            reason_code: "review_due";
                        }[];
                        budget_minutes: number;
                        used_minutes: number;
                        deferred_count: number;
                        /** @enum {string|null} */
                        reason_code: "no_due_items" | "budget_too_small" | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    NotificationsController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string | null;
                            title: string;
                            body: string;
                            /** Format: date-time */
                            due_at: string;
                            /** @enum {string} */
                            status: "delivered" | "read";
                            /** Format: date-time */
                            delivered_at: string | null;
                            /** Format: date-time */
                            read_at: string | null;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    NotificationsController_read: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    AuditController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                entity_type?: string;
                entity_id?: string;
                from?: string;
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            actor_id: string | null;
                            action: string;
                            entity_type: string;
                            /** Format: uuid */
                            entity_id: string | null;
                            /** Format: uuid */
                            trace_id: string;
                            safe_metadata: {
                                reason?: string;
                                status?: string;
                                roles?: string;
                                version?: number;
                                /** Format: uuid */
                                supersedes_id?: string;
                                previous_score?: number | null;
                                new_score?: number;
                                attendance?: string;
                            };
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
    LearningHistoryController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                entity_type?: "lesson" | "learning_plan" | "assessment" | "assignment" | "submission";
                entity_id?: string;
                from?: string;
                to?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            actor_id: string | null;
                            actor_display_name: string | null;
                            /** @enum {string} */
                            action: "learning_plan.created" | "learning_plan.updated" | "learning_plan.published" | "learning_plan.retired" | "learning_plan.stage_progress_updated" | "learning_plan.adapted" | "learning_plan.criteria_updated" | "learning_plan.observed" | "learning_plan.recommendation_decided" | "learning_plan.criterion_confirmed" | "learning_plan.improvement_started" | "learning_plan.reassessment_released" | "learning_plan.improvement_concluded" | "learning_plan.improvement_cancelled" | "assessment.created" | "assessment.updated" | "assessment.published" | "assessment.correction_created" | "assignment.created" | "submission.updated" | "submission.reviewed" | "lesson.booked" | "lesson.cancelled" | "lesson.completed" | "lesson.meeting_updated" | "lesson_note.updated" | "lesson_note.completed" | "lesson_preparation.created" | "lesson_agenda.created" | "lesson_follow_up.created" | "lesson_follow_up.completed" | "lesson_follow_up.cancelled";
                            /** @enum {string} */
                            entity_type: "lesson" | "learning_plan" | "assessment" | "assignment" | "submission";
                            /** Format: uuid */
                            entity_id: string;
                            safe_metadata: {
                                version?: number;
                                previous_version?: number;
                                revision?: number;
                                reason?: string;
                                /** Format: uuid */
                                supersedes_id?: string;
                                previous_score?: number | null;
                                new_score?: number;
                                /** @enum {string} */
                                attendance?: "attended" | "no_show";
                                /** @enum {string} */
                                policy?: "refundable" | "late";
                                /** Format: uuid */
                                item_id?: string;
                                /** Format: uuid */
                                source_plan_id?: string;
                                /** Format: uuid */
                                cycle_id?: string;
                                /** Format: uuid */
                                action_id?: string;
                                preparation_version?: number | null;
                                /** @enum {string} */
                                owner_role?: "student" | "teacher";
                                /** @enum {string} */
                                follow_up_status?: "open" | "completed" | "cancelled";
                                shift_days?: number;
                                /** @enum {string} */
                                status?: "not_started" | "in_progress" | "completed";
                                /** @enum {string} */
                                previous_status?: "not_started" | "in_progress" | "completed";
                            };
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                    };
                };
            };
            400: components["responses"]["Problem"];
            401: components["responses"]["Problem"];
            403: components["responses"]["Problem"];
            404: components["responses"]["Problem"];
            409: components["responses"]["Problem"];
            413: components["responses"]["Problem"];
            422: components["responses"]["Problem"];
            429: components["responses"]["Problem"];
            500: components["responses"]["Problem"];
            503: components["responses"]["Problem"];
        };
    };
}
