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
        get: operations["AuthController_listSessions"];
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
    "/api/v1/auth/sessions/others": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AuthController_revokeOtherSessions"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AuthController_revokeSession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password-resets/request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_requestPasswordReset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password-resets/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AuthController_confirmPasswordReset"];
        delete?: never;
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
        get: operations["UserController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["UserController_patch"];
        trace?: never;
    };
    "/api/v1/users/{id}/roles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["UserController_updateRoles"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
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
    "/api/v1/admin/permissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RbacController_listPermissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/roles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RbacController_listRoles"];
        put?: never;
        post: operations["RbacController_createRole"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/roles/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["RbacController_deleteRole"];
        options?: never;
        head?: never;
        patch: operations["RbacController_updateRole"];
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
    "/api/v1/courses/{id}": {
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
        patch: operations["AcademicsController_patchCourse"];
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
        get: operations["AcademicsController_enrollment"];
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
    "/api/v1/teachers/me/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AcademicsController_teacherProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AcademicsController_patchTeacherProfile"];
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
    "/api/v1/admin/teachers/{id}/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AcademicsController_adminTeacherProfile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["AcademicsController_patchAdminTeacherProfile"];
        trace?: never;
    };
    "/api/v1/student/enrollment-request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EnrollmentRequestsController_mine"];
        put?: never;
        post: operations["EnrollmentRequestsController_submit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/student/enrollment-request/{id}": {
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
        patch: operations["EnrollmentRequestsController_update"];
        trace?: never;
    };
    "/api/v1/admin/enrollment-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EnrollmentRequestsController_pending"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/enrollment-requests/metrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["EnrollmentRequestsController_metrics"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/enrollment-requests/{id}": {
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
        patch: operations["EnrollmentRequestsController_review"];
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
    "/api/v1/enrollments/{id}/payment-order-quote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PaymentOrdersController_quote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PaymentOrdersController_list"];
        put?: never;
        post: operations["PaymentOrdersController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-orders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["PaymentOrdersController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-orders/{id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PaymentOrdersController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-orders/{id}/demo-checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PaymentOrdersController_demoCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/billing/webhooks/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WebhookReconciliationController_receive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/billing/webhook-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["WebhookReconciliationController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/billing/webhook-events/{id}/resolutions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WebhookReconciliationController_resolve"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/payment-records/{id}/lot-verifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["WebhookReconciliationController_verifyLot"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/credit-lots": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RefundsController_creditLots"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/refund-quote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RefundsController_quote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/refund-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RefundsController_list"];
        put?: never;
        post: operations["RefundsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/refund-requests/{id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RefundsController_cancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/refund-requests/{id}/approvals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RefundsController_approve"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/refund-requests/{id}/uncertain-transfers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RefundsController_uncertainTransfer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/refund-requests/{id}/rejections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RefundsController_reject"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/refund-requests/{id}/settlements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["RefundsController_settle"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/scheduling/limits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_limits"];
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
        get: operations["SchedulingController_availabilitiesList"];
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
        get: operations["SchedulingController_availabilityDetail"];
        put?: never;
        post?: never;
        delete: operations["SchedulingController_remove"];
        options?: never;
        head?: never;
        patch: operations["SchedulingController_patch"];
        trace?: never;
    };
    "/api/v1/teacher-availabilities/batch/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_batchPreview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher-availabilities/batch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_batch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher-availabilities/block-day": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_blockDay"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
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
    "/api/v1/enrollments/{id}/booking-options": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_bookingOptions"];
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
    "/api/v1/teacher/schedule.ics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["SchedulingController_exportTeacherIcs"];
        put?: never;
        post?: never;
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
    "/api/v1/lessons/bulk-meeting-link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_bulkMeetingLink"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/reschedules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_reschedule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lesson-series/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_previewSeries"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lesson-series": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["SchedulingController_bookSeries"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/teacher-no-show": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DisputesController_reportTeacherNoShow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/disputes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DisputesController_createDispute"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/dispute": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DisputesController_getForLesson"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/lesson-disputes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["DisputesController_listAdmin"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/lesson-disputes/{id}/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["DisputesController_resolve"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assignments/{id}/submission-attempts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningCyclesController_attempts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/submission-attempts/{id}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningCyclesController_reviews"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/submissions/{id}/revision-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningCyclesController_revisions"];
        put?: never;
        post: operations["LearningCyclesController_request"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/submission-revision-requests/{id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningCyclesController_cancelRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/reassessment-checkpoints": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningCyclesController_listCheckpoints"];
        put?: never;
        post: operations["LearningCyclesController_createCheckpoint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reassessment-checkpoints": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LearningCyclesController_due"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reassessment-checkpoints/{id}/completions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningCyclesController_complete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reassessment-checkpoints/{id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["LearningCyclesController_cancelCheckpoint"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/learning-goals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GoalEvidenceController_lessonGoals"];
        put: operations["GoalEvidenceController_putLesson"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assignments/{id}/learning-goals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GoalEvidenceController_assignmentGoals"];
        put: operations["GoalEvidenceController_putAssignment"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/learning-plan-items/{itemId}/evidence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["GoalEvidenceController_evidence"];
        put?: never;
        post: operations["GoalEvidenceController_record"];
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
        get: operations["AgendaController_get"];
        put: operations["AgendaController_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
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
    "/api/v1/enrollments/{id}/plans/starter-draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["PlansController_createStarterDraft"];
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
    "/api/v1/assignments/{id}/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentsController_listForAssignment"];
        put?: never;
        post: operations["AttachmentsController_uploadForAssignment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/assignments/{id}/submission/attachments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentsController_listForSubmission"];
        put?: never;
        post: operations["AttachmentsController_uploadForSubmission"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/{id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AttachmentsController_downloadContent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/attachments/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["AttachmentsController_remove"];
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
        /** @description Admins can request custom ranges up to 90 days. Teachers can request their own UTC calendar month more than 30 days after it ends. Feedback statistics are hidden from teachers until the finalized month has feedback from at least three distinct students. */
        get: operations["QualityController_report"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/teaching-quality/overview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Admin multi-teacher quality comparison across all active teachers. */
        get: operations["QualityController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/teaching-quality/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Admin-only paginated lesson feedback inbox with rating and date filters. */
        get: operations["QualityController_feedbackInbox"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/teaching-context": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TeachingContextController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/rubrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["RubricsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/rubrics/{version}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Approve a pending_specialist_review rubric version after specialist verification. */
        post: operations["RubricsController_approve"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/kanban": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["KanbanController_getBoard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/kanban/cards": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["KanbanController_createCard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/kanban/sync-ai": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["KanbanController_syncAi"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/kanban/cards/{cardId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["KanbanController_deleteCard"];
        options?: never;
        head?: never;
        patch: operations["KanbanController_updateCard"];
        trace?: never;
    };
    "/api/v1/kanban/cards/{cardId}/move": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["KanbanController_moveCard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/kanban/cards/{cardId}/archive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["KanbanController_archiveCard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/kanban/cards/{cardId}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["KanbanController_restoreCard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/kanban/cards/{cardId}/subtasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["KanbanController_createSubtask"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/kanban/cards/{cardId}/subtasks/{subtaskId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["KanbanController_deleteSubtask"];
        options?: never;
        head?: never;
        patch: operations["KanbanController_updateSubtask"];
        trace?: never;
    };
    "/api/v1/teacher/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Teacher-scoped daily action hub snapshot in a single REPEATABLE READ, READ ONLY transaction. */
        get: operations["TeacherDashboardController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/feedback-snippets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description List feedback snippets owned by the authenticated teacher, most recent first. */
        get: operations["TeacherSnippetsController_list"];
        put?: never;
        /** @description Create a feedback snippet owned by the authenticated teacher (max 50). */
        post: operations["TeacherSnippetsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/feedback-snippets/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Delete an owned feedback snippet with optimistic version check. */
        delete: operations["TeacherSnippetsController_remove"];
        options?: never;
        head?: never;
        /** @description Update an owned feedback snippet with optimistic version check. */
        patch: operations["TeacherSnippetsController_patch"];
        trace?: never;
    };
    "/api/v1/teacher/roster": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Zero-N+1 mentored enrollment radar with credit units, lesson cadence, overdue/pending assignments, due reassessments, and active-only risk flags. */
        get: operations["TeacherWorkspaceController_roster"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/teaching-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Operational Vietnam-time (Asia/Ho_Chi_Minh) monthly teaching summary from lesson details and lesson notes. */
        get: operations["TeacherWorkspaceController_teachingSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/teacher/grading-queue": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description FIFO grading queue of pending unreviewed submissions owned by the authenticated teacher, ordered oldest-first. */
        get: operations["TeacherWorkspaceController_gradingQueue"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/payroll/teaching-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Monthly Vietnam-time teaching hours, configured hourly rate, and estimated payout across active teachers. */
        get: operations["AdminPayrollController_teachingSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiController_list"];
        put?: never;
        post: operations["AiController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-jobs/{id}/decisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiController_decide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/ai-consent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiConsentController_get"];
        put: operations["AiConsentController_update"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/recommendations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiPracticeController_recommendations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/study-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiPracticeController_studySummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/coach-ask": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiPracticeController_askCoach"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiPracticeController_listSessions"];
        put?: never;
        post: operations["AiPracticeController_createSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiPracticeController_getSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/sessions/{id}/audio": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiPracticeController_getSessionAudio"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/sessions/{id}/attempts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiPracticeController_submitAttempt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/sessions/{id}/attempts/audio": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiPracticeController_submitAudioAttempt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/sessions/{id}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiPracticeController_completeSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/review-cards": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiPracticeController_listReviewCards"];
        put?: never;
        post: operations["AiPracticeController_createReviewCard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/review-cards/{id}": {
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
        patch: operations["AiPracticeController_patchReviewCard"];
        trace?: never;
    };
    "/api/v1/ai-practice/review-cards/{id}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiPracticeController_reviewCard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/ai-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiSettingsController_get"];
        put: operations["AiSettingsController_update"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/ai-settings/reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiSettingsController_reset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/ai-settings/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiSettingsController_test"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/conversations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiConversationController_list"];
        put?: never;
        post: operations["AiConversationController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/conversations/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiConversationController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/conversations/{id}/turns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiConversationController_sendTurn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/conversations/{id}/turns/audio": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiConversationController_sendAudioTurn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/conversations/{id}/turns/{turnId}/audio": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AiConversationController_getTurnAudio"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai-practice/conversations/{id}/finish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AiConversationController_finish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enrollments/{id}/knowledge-graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["KnowledgeGraphController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lessons/{id}/vocab-cards": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["LessonVocabController_listLessonVocabCards"];
        put?: never;
        post: operations["LessonVocabController_pushLessonVocabCards"];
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
    "/api/v1/notifications/read-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["NotificationsController_readAll"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/notifications/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["NotificationsController_preferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["NotificationsController_updatePreferences"];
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
    "/api/v1/admin/email-outbox": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AdminEmailOutboxController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/email-outbox/{id}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AdminEmailOutboxController_retry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/chat/threads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ChatController_listThreads"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/chat/threads/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["ChatController_listMessages"];
        put?: never;
        post: operations["ChatController_sendMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/chat/threads/{id}/reads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["ChatController_markRead"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/support-tickets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TicketsController_list"];
        put?: never;
        post: operations["TicketsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/support-tickets/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["TicketsController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["TicketsController_patch"];
        trace?: never;
    };
    "/api/v1/support-tickets/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["TicketsController_addMessage"];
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
    "/api/v1/admissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AdmissionsController_list"];
        put?: never;
        post: operations["AdmissionsController_submit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admissions/verify-email": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AdmissionsController_activate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admissions/verification-emails": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AdmissionsController_resend"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admissions/resubmit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["AdmissionsController_getResubmission"];
        put?: never;
        post: operations["AdmissionsController_resubmit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admissions/{id}/decisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["AdmissionsController_decide"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/student/first-conversation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FirstConversationController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["FirstConversationController_update"];
        trace?: never;
    };
    "/api/v1/student/first-conversation/assessment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["FirstConversationAssessmentController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["FirstConversationAssessmentController_update"];
        trace?: never;
    };
    "/api/v1/student/first-conversation/assessment/speaking": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["FirstConversationAssessmentController_upload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Admin-only snapshot. from/to are inclusive Vietnam calendar dates, at most 90 days. Receipts sum confirmed payments by confirmed_at and refunds sum paid refund requests by paid_at within [from_instant, to_exclusive). Other counts reflect as_of. pending_refunds includes requests awaiting approval, payout, or payout reconciliation. bank_exceptions counts bank events needing review. Today excludes cancelled lessons. Overdue means scheduled with end before as_of. Low credits means active enrollment with at most two available units, including zero. Active student/teacher counts refer to active accounts by role. */
        get: operations["DashboardController_overview"];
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
            errors?: {
                path: (string | number)[];
                /** @enum {string} */
                code: "INVALID_TYPE" | "TOO_SMALL" | "TOO_BIG" | "INVALID_FORMAT" | "INVALID_VALUE" | "INVALID_INPUT";
            }[];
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
    AuthController_listSessions: {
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
                        items: {
                            /** Format: uuid */
                            id: string;
                            device_label: string | null;
                            ip_address: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            last_seen_at: string;
                            /** Format: date-time */
                            expires_at: string;
                            is_current: boolean;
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
                            permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                            admin_roles: {
                                /** Format: uuid */
                                id: string;
                                slug: string;
                                name: string;
                            }[];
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
    AuthController_revokeOtherSessions: {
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
    AuthController_revokeSession: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
    AuthController_requestPasswordReset: {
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
                };
            };
        };
        responses: {
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        accepted: boolean;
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
    AuthController_confirmPasswordReset: {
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
                    token: string;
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
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        admin_roles: {
                            /** Format: uuid */
                            id: string;
                            slug: string;
                            name: string;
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
                            permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                            admin_roles: {
                                /** Format: uuid */
                                id: string;
                                slug: string;
                                name: string;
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
                    admin_role_ids?: string[];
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
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        admin_roles: {
                            /** Format: uuid */
                            id: string;
                            slug: string;
                            name: string;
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
    UserController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        admin_roles: {
                            /** Format: uuid */
                            id: string;
                            slug: string;
                            name: string;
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
    UserController_patch: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        admin_roles: {
                            /** Format: uuid */
                            id: string;
                            slug: string;
                            name: string;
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
    UserController_updateRoles: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    roles?: ("admin" | "teacher" | "student")[];
                    admin_role_ids?: string[];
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
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        admin_roles: {
                            /** Format: uuid */
                            id: string;
                            slug: string;
                            name: string;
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
    UserController_reset: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
    RbacController_listPermissions: {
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
                        items: {
                            /** @enum {string} */
                            code: "dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view";
                            /** @enum {string} */
                            group: "overview" | "finance" | "academics" | "operations" | "system";
                            label: string;
                            description: string;
                            sensitive: boolean;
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
    RbacController_listRoles: {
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
                        items: {
                            /** Format: uuid */
                            id: string;
                            slug: string;
                            name: string;
                            description: string;
                            is_system: boolean;
                            permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                            assigned_user_count: number;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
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
    RbacController_createRole: {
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
                    slug: string;
                    name: string;
                    /** @default  */
                    description?: string;
                    permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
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
                        slug: string;
                        name: string;
                        description: string;
                        is_system: boolean;
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        assigned_user_count: number;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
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
    RbacController_deleteRole: {
        parameters: {
            query: {
                version: number;
            };
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
    RbacController_updateRole: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    name?: string;
                    description?: string;
                    permissions?: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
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
                        slug: string;
                        name: string;
                        description: string;
                        is_system: boolean;
                        permissions: ("dashboard.view" | "billing.view" | "billing.manage" | "billing.refunds.approve" | "academics.view" | "academics.manage" | "admissions.view" | "admissions.manage" | "scheduling.view" | "scheduling.manage" | "quality.view" | "support.view" | "support.manage" | "users.view" | "users.manage" | "rbac.manage" | "ai.view" | "ai.manage" | "ai.settings.manage" | "audit.view")[];
                        assigned_user_count: number;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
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
                            /** @enum {string} */
                            onboarding_policy: "flexible" | "diagnostic_required";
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
                    /**
                     * @default flexible
                     * @enum {string}
                     */
                    onboarding_policy?: "flexible" | "diagnostic_required";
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
                        /** @enum {string} */
                        onboarding_policy: "flexible" | "diagnostic_required";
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
    AcademicsController_patchCourse: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    package_units?: number;
                    price_vnd?: number;
                    /** @enum {string} */
                    onboarding_policy?: "flexible" | "diagnostic_required";
                    active?: boolean;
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
                        code: string;
                        title: string;
                        package_units: number;
                        price_vnd: number;
                        /** @enum {string} */
                        onboarding_policy: "flexible" | "diagnostic_required";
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
                student_id?: string;
                status?: "active" | "paused" | "closed";
                q?: string;
                role?: "admin" | "teacher" | "student";
                low_credits?: "true" | "false";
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
                            onboarding_policy_snapshot: "flexible" | "diagnostic_required";
                            /** @enum {string} */
                            onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                            /** @enum {string} */
                            status: "active" | "paused" | "closed";
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            student_display_name?: string;
                            mentor_display_name?: string;
                            credits_available?: number;
                            can_record_payment?: boolean;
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
                    student_id: string;
                    /** Format: uuid */
                    mentor_id: string;
                    /** Format: uuid */
                    course_id: string;
                    /** @enum {string} */
                    onboarding_policy?: "flexible" | "diagnostic_required";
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
                        onboarding_policy_snapshot: "flexible" | "diagnostic_required";
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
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
    AcademicsController_enrollment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        student_id: string;
                        /** Format: uuid */
                        mentor_id: string;
                        /** Format: uuid */
                        course_id: string;
                        course_title_snapshot: string;
                        package_units_snapshot: number;
                        agreed_price_vnd?: number;
                        /** @enum {string} */
                        onboarding_policy_snapshot: "flexible" | "diagnostic_required";
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                        /** @enum {string} */
                        status: "active" | "paused" | "closed";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        mentor_display_name?: string;
                        credits_available?: number;
                        can_record_payment?: boolean;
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    status?: "active" | "paused" | "closed";
                    /** Format: uuid */
                    mentor_id?: string;
                    /** @enum {boolean} */
                    learner_consented_to_mentor_change?: true;
                    /** @enum {string} */
                    onboarding_policy?: "flexible" | "diagnostic_required";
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
                        agreed_price_vnd?: number;
                        /** @enum {string} */
                        onboarding_policy_snapshot: "flexible" | "diagnostic_required";
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                        /** @enum {string} */
                        status: "active" | "paused" | "closed";
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        mentor_display_name?: string;
                        credits_available?: number;
                        can_record_payment?: boolean;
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
            path: {
                id: string;
            };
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
                        weekly_study_goal_days: number;
                        /** @enum {string|null} */
                        cefr_target?: "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
                        /** Format: date */
                        target_deadline?: string | null;
                        preferred_skills?: ("speaking" | "listening" | "reading" | "writing" | "vocabulary")[];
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    contact?: string | null;
                    target_description?: string;
                    weekly_study_goal_days?: number;
                    /** @enum {string|null} */
                    cefr_target?: "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
                    /** Format: date */
                    target_deadline?: string | null;
                    preferred_skills?: ("speaking" | "listening" | "reading" | "writing" | "vocabulary")[];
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
                        weekly_study_goal_days: number;
                        /** @enum {string|null} */
                        cefr_target?: "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
                        /** Format: date */
                        target_deadline?: string | null;
                        preferred_skills?: ("speaking" | "listening" | "reading" | "writing" | "vocabulary")[];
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
    AcademicsController_teacherProfile: {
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
                        bio: string;
                        timezone: string;
                        default_meeting_url: string | null;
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
    AcademicsController_patchTeacherProfile: {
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
                    default_meeting_url: string | "" | (null);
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
                        bio: string;
                        timezone: string;
                        default_meeting_url: string | null;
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
                first_purchase?: "true";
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
    AcademicsController_adminTeacherProfile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        bio: string;
                        specialties: string;
                        experience_years: number;
                        profile_url: string | null;
                        hourly_rate_vnd: number | null;
                        timezone: string;
                        default_meeting_url: string | null;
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
    AcademicsController_patchAdminTeacherProfile: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    bio?: string;
                    specialties?: string;
                    experience_years?: number;
                    profile_url?: string | "" | (null);
                    hourly_rate_vnd?: number | null;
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
                        bio: string;
                        specialties: string;
                        experience_years: number;
                        profile_url: string | null;
                        hourly_rate_vnd: number | null;
                        timezone: string;
                        default_meeting_url: string | null;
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
    EnrollmentRequestsController_mine: {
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
                        course_id: string | null;
                        request: {
                            /** Format: uuid */
                            course_id: string;
                            /** Format: uuid */
                            mentor_id: string;
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            student_id: string;
                            student_name: string;
                            course_name: string;
                            mentor_name: string;
                            /** @enum {string} */
                            status: "pending" | "needs_change" | "approved" | "withdrawn";
                            /** Format: uuid */
                            enrollment_id: string | null;
                            reason: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        paid?: boolean;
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
    EnrollmentRequestsController_submit: {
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
                    course_id: string;
                    /** Format: uuid */
                    mentor_id: string;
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
                        course_id: string;
                        /** Format: uuid */
                        mentor_id: string;
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        student_id: string;
                        student_name: string;
                        course_name: string;
                        mentor_name: string;
                        /** @enum {string} */
                        status: "pending" | "needs_change" | "approved" | "withdrawn";
                        /** Format: uuid */
                        enrollment_id: string | null;
                        reason: string | null;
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
    EnrollmentRequestsController_update: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    course_id: string;
                    /** Format: uuid */
                    mentor_id: string;
                    version: number;
                } | {
                    /** @enum {string} */
                    action: "withdraw";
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
                        course_id: string;
                        /** Format: uuid */
                        mentor_id: string;
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        student_id: string;
                        student_name: string;
                        course_name: string;
                        mentor_name: string;
                        /** @enum {string} */
                        status: "pending" | "needs_change" | "approved" | "withdrawn";
                        /** Format: uuid */
                        enrollment_id: string | null;
                        reason: string | null;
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
    EnrollmentRequestsController_pending: {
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
                            course_id: string;
                            /** Format: uuid */
                            mentor_id: string;
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            student_id: string;
                            student_name: string;
                            course_name: string;
                            mentor_name: string;
                            /** @enum {string} */
                            status: "pending" | "needs_change" | "approved" | "withdrawn";
                            /** Format: uuid */
                            enrollment_id: string | null;
                            reason: string | null;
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
    EnrollmentRequestsController_metrics: {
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
                        pending: number;
                        approved: number;
                        average_approval_minutes: number | null;
                        mature_requests: number;
                        completed_within_14_days: number;
                        paid: number;
                        paid_without_booking: number;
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
    EnrollmentRequestsController_review: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "approve";
                    version: number;
                } | {
                    /** @enum {string} */
                    action: "needs_change";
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
                        course_id: string;
                        /** Format: uuid */
                        mentor_id: string;
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        student_id: string;
                        student_name: string;
                        course_name: string;
                        mentor_name: string;
                        /** @enum {string} */
                        status: "pending" | "needs_change" | "approved" | "withdrawn";
                        /** Format: uuid */
                        enrollment_id: string | null;
                        reason: string | null;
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
    BillingController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                enrollment_id?: string;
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
                            method: "cash" | "bank_transfer" | "complimentary";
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
                            can_confirm?: boolean;
                            can_void?: boolean;
                            student_display_name?: string;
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
                    enrollment_id: string;
                    amount_vnd: number;
                    credit_units: number;
                    /** @enum {string} */
                    method: "cash" | "bank_transfer" | "complimentary";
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
                        method: "cash" | "bank_transfer" | "complimentary";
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
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        method: "cash" | "bank_transfer" | "complimentary";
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
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        method: "cash" | "bank_transfer" | "complimentary";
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
            path: {
                id: string;
            };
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
                            kind: "grant" | "reserve" | "release" | "consume" | "refund_hold" | "refund_release" | "refund_paid" | "dispute_refund" | "admin_compensation";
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
                        detailed_totals?: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    PaymentOrdersController_quote: {
        parameters: {
            query?: {
                credit_units?: number;
            };
            header?: never;
            path: {
                id: string;
            };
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
                        qr_valid_minutes?: number;
                        available: boolean;
                        can_choose_credit_units: boolean;
                        blocked_code: string | null;
                        amount_vnd: number | null;
                        credit_units: number;
                        min_credit_units: number;
                        max_credit_units: number;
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
    PaymentOrdersController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                enrollment_id?: string;
                status?: "pending" | "paid" | "expired" | "cancelled";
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
                            created_by: string;
                            provider: string;
                            order_code: string;
                            bank_bin: string;
                            account_number: string;
                            account_name: string;
                            amount_vnd: number;
                            credit_units: number;
                            /** @enum {string} */
                            status: "pending" | "paid" | "expired" | "cancelled";
                            can_cancel?: boolean;
                            sandbox_checkout_available?: boolean;
                            /** Format: uuid */
                            payment_id: string | null;
                            qr_payload: string;
                            transfer_content: string;
                            /** Format: date-time */
                            expires_at: string;
                            /** Format: date-time */
                            paid_at: string | null;
                            /** Format: date-time */
                            cancelled_at: string | null;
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
    PaymentOrdersController_create: {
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
                    enrollment_id: string;
                    credit_units: number;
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
                        created_by: string;
                        provider: string;
                        order_code: string;
                        bank_bin: string;
                        account_number: string;
                        account_name: string;
                        amount_vnd: number;
                        credit_units: number;
                        /** @enum {string} */
                        status: "pending" | "paid" | "expired" | "cancelled";
                        can_cancel?: boolean;
                        sandbox_checkout_available?: boolean;
                        /** Format: uuid */
                        payment_id: string | null;
                        qr_payload: string;
                        transfer_content: string;
                        /** Format: date-time */
                        expires_at: string;
                        /** Format: date-time */
                        paid_at: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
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
    PaymentOrdersController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        created_by: string;
                        provider: string;
                        order_code: string;
                        bank_bin: string;
                        account_number: string;
                        account_name: string;
                        amount_vnd: number;
                        credit_units: number;
                        /** @enum {string} */
                        status: "pending" | "paid" | "expired" | "cancelled";
                        can_cancel?: boolean;
                        sandbox_checkout_available?: boolean;
                        /** Format: uuid */
                        payment_id: string | null;
                        qr_payload: string;
                        transfer_content: string;
                        /** Format: date-time */
                        expires_at: string;
                        /** Format: date-time */
                        paid_at: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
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
    PaymentOrdersController_cancel: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        created_by: string;
                        provider: string;
                        order_code: string;
                        bank_bin: string;
                        account_number: string;
                        account_name: string;
                        amount_vnd: number;
                        credit_units: number;
                        /** @enum {string} */
                        status: "pending" | "paid" | "expired" | "cancelled";
                        can_cancel?: boolean;
                        sandbox_checkout_available?: boolean;
                        /** Format: uuid */
                        payment_id: string | null;
                        qr_payload: string;
                        transfer_content: string;
                        /** Format: date-time */
                        expires_at: string;
                        /** Format: date-time */
                        paid_at: string | null;
                        /** Format: date-time */
                        cancelled_at: string | null;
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
    PaymentOrdersController_demoCheckout: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    card_number: string;
                    cardholder_name: string;
                    expiry: string;
                    cvv: string;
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
                        order: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            created_by: string;
                            provider: string;
                            order_code: string;
                            bank_bin: string;
                            account_number: string;
                            account_name: string;
                            amount_vnd: number;
                            credit_units: number;
                            /** @enum {string} */
                            status: "pending" | "paid" | "expired" | "cancelled";
                            can_cancel?: boolean;
                            sandbox_checkout_available?: boolean;
                            /** Format: uuid */
                            payment_id: string | null;
                            qr_payload: string;
                            transfer_content: string;
                            /** Format: date-time */
                            expires_at: string;
                            /** Format: date-time */
                            paid_at: string | null;
                            /** Format: date-time */
                            cancelled_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        };
                        webhook_event: {
                            /** Format: uuid */
                            id: string;
                            /** @enum {string} */
                            status: "received" | "matched" | "needs_review" | "reconciled" | "ignored";
                            duplicate: boolean;
                            /** Format: uuid */
                            order_id: string | null;
                            /** Format: uuid */
                            payment_id: string | null;
                            exception_code: string | null;
                        };
                        /** @enum {string} */
                        scenario: "approved" | "amount_mismatch";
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
    WebhookReconciliationController_receive: {
        parameters: {
            query?: never;
            header?: {
                authorization?: string;
                "x-webhook-signature"?: string;
            };
            path: {
                provider: "vietqr_sepay" | "vietqr_sandbox";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    provider_tx_id: string;
                    account_number: string;
                    /** @enum {string} */
                    transfer_direction: "in" | "out";
                    currency: string;
                    amount_vnd: number;
                    /** @default  */
                    transfer_content?: string;
                    /** Format: date-time */
                    occurred_at: string;
                } & {
                    [key: string]: unknown;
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
                        status: "received" | "matched" | "needs_review" | "reconciled" | "ignored";
                        duplicate: boolean;
                        /** Format: uuid */
                        order_id: string | null;
                        /** Format: uuid */
                        payment_id: string | null;
                        exception_code: string | null;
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
    WebhookReconciliationController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                status?: "received" | "matched" | "needs_review" | "reconciled" | "ignored";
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
                            provider: string;
                            account_number: string;
                            provider_tx_id: string;
                            amount_vnd: number;
                            transfer_content: string;
                            /** Format: date-time */
                            occurred_at: string;
                            /** @enum {string} */
                            status: "received" | "matched" | "needs_review" | "reconciled" | "ignored";
                            /** @enum {string} */
                            verification_mode: "live_hmac" | "sandbox_fixture";
                            exception_code: string | null;
                            /** Format: uuid */
                            order_id: string | null;
                            /** Format: uuid */
                            payment_id: string | null;
                            /** Format: uuid */
                            reconciled_by: string | null;
                            /** Format: date-time */
                            reconciled_at: string | null;
                            reconciliation_note: string | null;
                            version: number;
                            /** Format: date-time */
                            received_at: string;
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
    WebhookReconciliationController_resolve: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "reconcile" | "ignore";
                    /** Format: uuid */
                    order_id?: string;
                    /** @enum {boolean} */
                    learner_consented_to_mentor_change?: true;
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
                        provider: string;
                        account_number: string;
                        provider_tx_id: string;
                        amount_vnd: number;
                        transfer_content: string;
                        /** Format: date-time */
                        occurred_at: string;
                        /** @enum {string} */
                        status: "received" | "matched" | "needs_review" | "reconciled" | "ignored";
                        /** @enum {string} */
                        verification_mode: "live_hmac" | "sandbox_fixture";
                        exception_code: string | null;
                        /** Format: uuid */
                        order_id: string | null;
                        /** Format: uuid */
                        payment_id: string | null;
                        /** Format: uuid */
                        reconciled_by: string | null;
                        /** Format: date-time */
                        reconciled_at: string | null;
                        reconciliation_note: string | null;
                        version: number;
                        /** Format: date-time */
                        received_at: string;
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
    WebhookReconciliationController_verifyLot: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        payment_id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        total_units: number;
                        remaining_units: number;
                        held_units: number;
                        refunded_units: number;
                        amount_vnd: number;
                        /** @enum {string} */
                        lot_source: "confirmed_payment" | "legacy_unreconciled";
                        payment_reference: string;
                        /** @enum {string} */
                        payment_method: "cash" | "bank_transfer" | "complimentary";
                        /** @enum {string} */
                        confirmation_source: "manual_admin" | "webhook_auto" | "reconcile_admin";
                        payment_version: number;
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
    RefundsController_creditLots: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        legacy_blocked: boolean;
                        blocking_payment_ids: string[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
                        };
                        lots: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            payment_id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            total_units: number;
                            remaining_units: number;
                            held_units: number;
                            refunded_units: number;
                            amount_vnd: number;
                            /** @enum {string} */
                            lot_source: "confirmed_payment" | "legacy_unreconciled";
                            payment_reference: string;
                            /** @enum {string} */
                            payment_method: "cash" | "bank_transfer" | "complimentary";
                            /** @enum {string} */
                            confirmation_source: "manual_admin" | "webhook_auto" | "reconcile_admin";
                            payment_version: number;
                            /** Format: date-time */
                            created_at: string;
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
    RefundsController_quote: {
        parameters: {
            query?: {
                units?: number;
            };
            header?: never;
            path: {
                id: string;
            };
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
                        requested_units: number;
                        max_refundable_units: number;
                        amount_vnd: number;
                        legacy_blocked: boolean;
                        blocking_payment_ids: string[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
                        };
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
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
    RefundsController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                enrollment_id?: string;
                status?: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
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
                            requested_by: string;
                            units: number;
                            amount_vnd: number;
                            reason: string;
                            /** @enum {string} */
                            status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                            /** Format: uuid */
                            reviewed_by: string | null;
                            /** Format: date-time */
                            reviewed_at: string | null;
                            review_note: string | null;
                            /** Format: uuid */
                            paid_by: string | null;
                            /** Format: date-time */
                            paid_at: string | null;
                            payout_reference: string | null;
                            bank_bin: string | null;
                            bank_name: string | null;
                            bank_account_number: string | null;
                            bank_account_holder: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            student_display_name?: string;
                            allocations: {
                                /** Format: uuid */
                                lot_id: string;
                                /** Format: uuid */
                                payment_id: string;
                                units: number;
                                amount_vnd: number;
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
    RefundsController_create: {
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
                    enrollment_id: string;
                    units: number;
                    reason: string;
                    bank_bin?: string;
                    bank_name?: string;
                    bank_account_number?: string;
                    bank_account_holder?: string;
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
                        requested_by: string;
                        units: number;
                        amount_vnd: number;
                        reason: string;
                        /** @enum {string} */
                        status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                        /** Format: uuid */
                        reviewed_by: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        review_note: string | null;
                        /** Format: uuid */
                        paid_by: string | null;
                        /** Format: date-time */
                        paid_at: string | null;
                        payout_reference: string | null;
                        bank_bin: string | null;
                        bank_name: string | null;
                        bank_account_number: string | null;
                        bank_account_holder: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
                        }[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    RefundsController_cancel: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        requested_by: string;
                        units: number;
                        amount_vnd: number;
                        reason: string;
                        /** @enum {string} */
                        status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                        /** Format: uuid */
                        reviewed_by: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        review_note: string | null;
                        /** Format: uuid */
                        paid_by: string | null;
                        /** Format: date-time */
                        paid_at: string | null;
                        payout_reference: string | null;
                        bank_bin: string | null;
                        bank_name: string | null;
                        bank_account_number: string | null;
                        bank_account_holder: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
                        }[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    RefundsController_approve: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        requested_by: string;
                        units: number;
                        amount_vnd: number;
                        reason: string;
                        /** @enum {string} */
                        status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                        /** Format: uuid */
                        reviewed_by: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        review_note: string | null;
                        /** Format: uuid */
                        paid_by: string | null;
                        /** Format: date-time */
                        paid_at: string | null;
                        payout_reference: string | null;
                        bank_bin: string | null;
                        bank_name: string | null;
                        bank_account_number: string | null;
                        bank_account_holder: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
                        }[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    RefundsController_uncertainTransfer: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        requested_by: string;
                        units: number;
                        amount_vnd: number;
                        reason: string;
                        /** @enum {string} */
                        status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                        /** Format: uuid */
                        reviewed_by: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        review_note: string | null;
                        /** Format: uuid */
                        paid_by: string | null;
                        /** Format: date-time */
                        paid_at: string | null;
                        payout_reference: string | null;
                        bank_bin: string | null;
                        bank_name: string | null;
                        bank_account_number: string | null;
                        bank_account_holder: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
                        }[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    RefundsController_reject: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        requested_by: string;
                        units: number;
                        amount_vnd: number;
                        reason: string;
                        /** @enum {string} */
                        status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                        /** Format: uuid */
                        reviewed_by: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        review_note: string | null;
                        /** Format: uuid */
                        paid_by: string | null;
                        /** Format: date-time */
                        paid_at: string | null;
                        payout_reference: string | null;
                        bank_bin: string | null;
                        bank_name: string | null;
                        bank_account_number: string | null;
                        bank_account_holder: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
                        }[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    RefundsController_settle: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    payout_reference: string;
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
                        /** Format: uuid */
                        requested_by: string;
                        units: number;
                        amount_vnd: number;
                        reason: string;
                        /** @enum {string} */
                        status: "pending" | "approved" | "reconciliation_required" | "rejected" | "cancelled" | "paid";
                        /** Format: uuid */
                        reviewed_by: string | null;
                        /** Format: date-time */
                        reviewed_at: string | null;
                        review_note: string | null;
                        /** Format: uuid */
                        paid_by: string | null;
                        /** Format: date-time */
                        paid_at: string | null;
                        payout_reference: string | null;
                        bank_bin: string | null;
                        bank_name: string | null;
                        bank_account_number: string | null;
                        bank_account_holder: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        student_display_name?: string;
                        allocations: {
                            /** Format: uuid */
                            lot_id: string;
                            /** Format: uuid */
                            payment_id: string;
                            units: number;
                            amount_vnd: number;
                        }[];
                        balance: {
                            available: number;
                            lesson_reserved: number;
                            refund_held: number;
                            consumed: number;
                            refunded: number;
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
    SchedulingController_limits: {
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
                        min_availability_ms: number;
                        max_range_ms: number;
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
    SchedulingController_availabilitiesList: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                teacher_id?: string;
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
    SchedulingController_availabilityDetail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
            path: {
                id: string;
            };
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
            path: {
                id: string;
            };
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
    SchedulingController_batchPreview: {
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
                    teacher_id?: string;
                    slots: {
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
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
                        created_count: number;
                        skipped_overlap_count: number;
                        skipped_past_count: number;
                        created: {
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
                        skipped_overlap: {
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                        }[];
                        skipped_past: {
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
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
    SchedulingController_batch: {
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
                    teacher_id?: string;
                    slots: {
                        /** Format: date-time */
                        starts_at: string;
                        /** Format: date-time */
                        ends_at: string;
                    }[];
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
                        created_count: number;
                        skipped_overlap_count: number;
                        skipped_past_count: number;
                        created: {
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
                        skipped_overlap: {
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                        }[];
                        skipped_past: {
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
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
    SchedulingController_blockDay: {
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
                    teacher_id?: string;
                    date: string;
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
                        date: string;
                        deleted_ids: string[];
                        skipped_with_lessons: {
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
                        skipped_spanning_midnight: {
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
                        booked_lessons: {
                            /** Format: uuid */
                            id: string;
                            student_name: string;
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                            /** @enum {string} */
                            status: "scheduled" | "completed" | "no_show" | "teacher_no_show";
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
    SchedulingController_slots: {
        parameters: {
            query: {
                teacher_id: string;
                enrollment_id?: string;
                lesson_id?: string;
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
    SchedulingController_bookingOptions: {
        parameters: {
            query: {
                teacher_id: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                        /** Format: date-time */
                        earliest_slot: string;
                        /** Format: date-time */
                        latest_slot: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                        /** @enum {string|null} */
                        lesson_kind: "regular" | "diagnostic" | null;
                        first_paid_lesson_mentor_only?: boolean;
                        first_payment_confirmed?: boolean;
                        single_block: string | null;
                        series_block: string | null;
                        min_weeks: number;
                        max_weeks: number;
                        default_weeks: number;
                        week_options: number[];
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
    SchedulingController_list: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                from: string;
                to: string;
                teacher_id?: string;
                enrollment_id?: string;
                status?: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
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
                            status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                            /** @enum {string} */
                            lesson_kind: "diagnostic" | "regular";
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
                            /** Format: uuid */
                            rescheduled_from_id: string | null;
                            reschedule_count: number;
                            /** Format: uuid */
                            series_id: string | null;
                            has_notes?: boolean;
                            has_feedback?: boolean;
                            course_title_snapshot?: string;
                            student_display_name?: string;
                            teacher_display_name?: string;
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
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
    SchedulingController_exportTeacherIcs: {
        parameters: {
            query: {
                from: string;
                to: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description iCalendar schedule export */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/calendar": string;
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
            path: {
                id: string;
            };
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
                        dispute?: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            /** Format: uuid */
                            raised_by: string;
                            /** @enum {string} */
                            reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                            description: string;
                            evidence_urls: string[];
                            /** @enum {string} */
                            status: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                            resolution_note: string | null;
                            /** Format: uuid */
                            resolved_by: string | null;
                            /** Format: date-time */
                            resolved_at: string | null;
                            /** @enum {string|null} */
                            credit_action: "dispute_refund" | "admin_compensation" | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        actions: {
                            /** @enum {string|null} */
                            cancellation: "release" | "consume" | null;
                            can_reschedule: boolean;
                            reschedule_block: string | null;
                            reschedule_limit: number | null;
                            reschedule_notice_hours: number | null;
                            /** Format: uuid */
                            reschedule_teacher_id: string | null;
                            can_edit_meeting: boolean;
                            can_report_teacher_no_show?: boolean;
                            can_open_dispute?: boolean;
                            /** Format: date-time */
                            dispute_window_ends_at?: string | null;
                            reason_max_length: number;
                            /** Format: date-time */
                            earliest_slot: string;
                            /** Format: date-time */
                            latest_slot: string;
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
    SchedulingController_cancel: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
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
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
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
            path: {
                id: string;
            };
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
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
    SchedulingController_bulkMeetingLink: {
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
                    /** Format: uri */
                    meeting_url?: string;
                    /** @default true */
                    only_missing?: boolean;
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
                        updated_count: number;
                        skipped_count: number;
                        lesson_ids: string[];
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
    SchedulingController_reschedule: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    availability_id: string;
                    /** Format: date-time */
                    starts_at: string;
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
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
    SchedulingController_previewSeries: {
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
                    teacher_id: string;
                    /** Format: date-time */
                    anchor_starts_at: string;
                    /** @default 4 */
                    weeks?: number;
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
                        enrollment_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        /** Format: date-time */
                        anchor_starts_at: string;
                        weekday: number;
                        local_time: string;
                        weeks_requested: number;
                        credits_available: number;
                        max_bookable_items: number;
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                        onboarding_blocked: boolean;
                        slots: {
                            week_index: number;
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                            /** Format: uuid */
                            availability_id: string | null;
                            /** @enum {string} */
                            status: "available" | "conflict" | "outside_availability" | "outside_window";
                            conflict_reason: string | null;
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
    SchedulingController_bookSeries: {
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
                    enrollment_id: string;
                    /** Format: uuid */
                    teacher_id: string;
                    /** Format: date-time */
                    anchor_starts_at: string;
                    weeks_requested: number;
                    items: {
                        week_index: number;
                        /** Format: uuid */
                        availability_id: string;
                        /** Format: date-time */
                        starts_at: string;
                    }[];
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
                        teacher_id: string;
                        weekday: number;
                        local_time: string;
                        weeks_requested: number;
                        /** Format: date-time */
                        created_at: string;
                        lessons: {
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
                            status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                            /** @enum {string} */
                            lesson_kind: "diagnostic" | "regular";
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
                            /** Format: uuid */
                            rescheduled_from_id: string | null;
                            reschedule_count: number;
                            /** Format: uuid */
                            series_id: string | null;
                            has_notes?: boolean;
                            has_feedback?: boolean;
                            course_title_snapshot?: string;
                            student_display_name?: string;
                            teacher_display_name?: string;
                        }[];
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
    DisputesController_reportTeacherNoShow: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version?: number;
                    reason?: string;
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
                        status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** @enum {string} */
                        lesson_kind: "diagnostic" | "regular";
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
                        /** Format: uuid */
                        rescheduled_from_id: string | null;
                        reschedule_count: number;
                        /** Format: uuid */
                        series_id: string | null;
                        has_notes?: boolean;
                        has_feedback?: boolean;
                        course_title_snapshot?: string;
                        student_display_name?: string;
                        teacher_display_name?: string;
                        credits: {
                            available: number;
                            reserved: number;
                            consumed: number;
                        };
                        dispute?: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            /** Format: uuid */
                            raised_by: string;
                            /** @enum {string} */
                            reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                            description: string;
                            evidence_urls: string[];
                            /** @enum {string} */
                            status: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                            resolution_note: string | null;
                            /** Format: uuid */
                            resolved_by: string | null;
                            /** Format: date-time */
                            resolved_at: string | null;
                            /** @enum {string|null} */
                            credit_action: "dispute_refund" | "admin_compensation" | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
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
    DisputesController_createDispute: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                    description: string;
                    /** @default [] */
                    evidence_urls?: string[];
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
                        /** Format: uuid */
                        raised_by: string;
                        /** @enum {string} */
                        reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                        description: string;
                        evidence_urls: string[];
                        /** @enum {string} */
                        status: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                        resolution_note: string | null;
                        /** Format: uuid */
                        resolved_by: string | null;
                        /** Format: date-time */
                        resolved_at: string | null;
                        /** @enum {string|null} */
                        credit_action: "dispute_refund" | "admin_compensation" | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: date-time */
                        lesson_starts_at: string;
                        /** Format: date-time */
                        lesson_ends_at: string;
                        /** @enum {string} */
                        lesson_status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** Format: uuid */
                        student_id: string;
                        student_display_name: string;
                        /** Format: uuid */
                        teacher_id: string;
                        teacher_display_name: string;
                        course_title_snapshot: string;
                        raised_by_name: string;
                        resolved_by_name: string | null;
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
    DisputesController_getForLesson: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        lesson_id: string;
                        /** Format: uuid */
                        raised_by: string;
                        /** @enum {string} */
                        reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                        description: string;
                        evidence_urls: string[];
                        /** @enum {string} */
                        status: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                        resolution_note: string | null;
                        /** Format: uuid */
                        resolved_by: string | null;
                        /** Format: date-time */
                        resolved_at: string | null;
                        /** @enum {string|null} */
                        credit_action: "dispute_refund" | "admin_compensation" | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: date-time */
                        lesson_starts_at: string;
                        /** Format: date-time */
                        lesson_ends_at: string;
                        /** @enum {string} */
                        lesson_status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                        /** Format: uuid */
                        student_id: string;
                        student_display_name: string;
                        /** Format: uuid */
                        teacher_id: string;
                        teacher_display_name: string;
                        course_title_snapshot: string;
                        raised_by_name: string;
                        resolved_by_name: string | null;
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
    DisputesController_listAdmin: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                status?: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                lesson_id?: string;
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
                            lesson_id: string;
                            /** Format: uuid */
                            raised_by: string;
                            /** @enum {string} */
                            reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                            description: string;
                            evidence_urls: string[];
                            /** @enum {string} */
                            status: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                            resolution_note: string | null;
                            /** Format: uuid */
                            resolved_by: string | null;
                            /** Format: date-time */
                            resolved_at: string | null;
                            /** @enum {string|null} */
                            credit_action: "dispute_refund" | "admin_compensation" | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: date-time */
                            lesson_starts_at: string;
                            /** Format: date-time */
                            lesson_ends_at: string;
                            /** @enum {string} */
                            lesson_status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                            /** Format: uuid */
                            student_id: string;
                            student_display_name: string;
                            /** Format: uuid */
                            teacher_id: string;
                            teacher_display_name: string;
                            course_title_snapshot: string;
                            raised_by_name: string;
                            resolved_by_name: string | null;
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
    DisputesController_resolve: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    outcome: "upheld" | "dismissed" | "refund_credit" | "grant_bonus_credit";
                    resolution_note: string;
                    /**
                     * @default teacher_no_show
                     * @enum {string}
                     */
                    target_lesson_status?: "teacher_no_show" | "cancelled";
                    version?: number;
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
                        dispute: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            lesson_id: string;
                            /** Format: uuid */
                            raised_by: string;
                            /** @enum {string} */
                            reason_code: "teacher_absent" | "technical_issue" | "wrong_attendance" | "short_lesson" | "other";
                            description: string;
                            evidence_urls: string[];
                            /** @enum {string} */
                            status: "open" | "under_review" | "resolved_refund" | "resolved_upheld" | "dismissed";
                            resolution_note: string | null;
                            /** Format: uuid */
                            resolved_by: string | null;
                            /** Format: date-time */
                            resolved_at: string | null;
                            /** @enum {string|null} */
                            credit_action: "dispute_refund" | "admin_compensation" | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: date-time */
                            lesson_starts_at: string;
                            /** Format: date-time */
                            lesson_ends_at: string;
                            /** @enum {string} */
                            lesson_status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                            /** Format: uuid */
                            student_id: string;
                            student_display_name: string;
                            /** Format: uuid */
                            teacher_id: string;
                            teacher_display_name: string;
                            course_title_snapshot: string;
                            raised_by_name: string;
                            resolved_by_name: string | null;
                        };
                        lesson: {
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
                            status: "scheduled" | "completed" | "no_show" | "teacher_no_show" | "cancelled";
                            /** @enum {string} */
                            lesson_kind: "diagnostic" | "regular";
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
                            /** Format: uuid */
                            rescheduled_from_id: string | null;
                            reschedule_count: number;
                            /** Format: uuid */
                            series_id: string | null;
                            has_notes?: boolean;
                            has_feedback?: boolean;
                            course_title_snapshot?: string;
                            student_display_name?: string;
                            teacher_display_name?: string;
                        };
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
    LearningCyclesController_attempts: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                            submission_id: string;
                            attempt_no: number;
                            source_version: number;
                            answer_text: string;
                            /** Format: uri */
                            answer_url: string | null;
                            /** Format: date-time */
                            created_at: string;
                            imported: boolean;
                            review_count: number;
                            latest_review: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                attempt_id: string;
                                source_version: number;
                                /** Format: uuid */
                                reviewer_id: string;
                                reviewer_name: string;
                                score: number;
                                feedback: string;
                                /** Format: date-time */
                                created_at: string;
                                imported: boolean;
                            } | null;
                            latest_revision: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                submission_id: string;
                                /** Format: uuid */
                                attempt_id: string;
                                attempt_no: number;
                                /** Format: uuid */
                                review_id: string;
                                request_no: number;
                                /** Format: uuid */
                                requested_by: string;
                                requested_by_name: string;
                                instructions: string;
                                /** Format: date-time */
                                due_at: string;
                                /** Format: date-time */
                                created_at: string;
                                /** @enum {string} */
                                status: "open" | "expired" | "fulfilled" | "cancelled";
                                /** Format: uuid */
                                fulfilled_attempt_id: string | null;
                                cancellation_reason: string | null;
                            } | null;
                        }[];
                        next_cursor: string | null;
                        can_review: boolean;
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
    LearningCyclesController_reviews: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                            attempt_id: string;
                            source_version: number;
                            /** Format: uuid */
                            reviewer_id: string;
                            reviewer_name: string;
                            score: number;
                            feedback: string;
                            /** Format: date-time */
                            created_at: string;
                            imported: boolean;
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
    LearningCyclesController_revisions: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                            submission_id: string;
                            /** Format: uuid */
                            attempt_id: string;
                            attempt_no: number;
                            /** Format: uuid */
                            review_id: string;
                            request_no: number;
                            /** Format: uuid */
                            requested_by: string;
                            requested_by_name: string;
                            instructions: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: date-time */
                            created_at: string;
                            /** @enum {string} */
                            status: "open" | "expired" | "fulfilled" | "cancelled";
                            /** Format: uuid */
                            fulfilled_attempt_id: string | null;
                            cancellation_reason: string | null;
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
    LearningCyclesController_request: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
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
                        submission_id: string;
                        /** Format: uuid */
                        attempt_id: string;
                        attempt_no: number;
                        /** Format: uuid */
                        review_id: string;
                        request_no: number;
                        /** Format: uuid */
                        requested_by: string;
                        requested_by_name: string;
                        instructions: string;
                        /** Format: date-time */
                        due_at: string;
                        /** Format: date-time */
                        created_at: string;
                        /** @enum {string} */
                        status: "open" | "expired" | "fulfilled" | "cancelled";
                        /** Format: uuid */
                        fulfilled_attempt_id: string | null;
                        cancellation_reason: string | null;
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
    LearningCyclesController_cancelRevision: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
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
                        submission_id: string;
                        /** Format: uuid */
                        attempt_id: string;
                        attempt_no: number;
                        /** Format: uuid */
                        review_id: string;
                        request_no: number;
                        /** Format: uuid */
                        requested_by: string;
                        requested_by_name: string;
                        instructions: string;
                        /** Format: date-time */
                        due_at: string;
                        /** Format: date-time */
                        created_at: string;
                        /** @enum {string} */
                        status: "open" | "expired" | "fulfilled" | "cancelled";
                        /** Format: uuid */
                        fulfilled_attempt_id: string | null;
                        cancellation_reason: string | null;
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
    LearningCyclesController_listCheckpoints: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                            student_name: string;
                            course_title: string;
                            /** Format: uuid */
                            baseline_assessment_id: string;
                            /** Format: date-time */
                            baseline_assessed_at: string;
                            rubric_version: string;
                            rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            /** Format: uuid */
                            plan_id: string | null;
                            /** @enum {string} */
                            trigger_kind: "date" | "completed_lessons";
                            /** Format: date */
                            due_date: string | null;
                            completed_lessons: number | null;
                            baseline_completed_count: number;
                            completed_since: number;
                            remaining_lessons: number | null;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** @enum {string} */
                            status: "upcoming" | "due" | "completed" | "cancelled";
                            /** Format: uuid */
                            completed_assessment_id: string | null;
                            cancellation_reason: string | null;
                            plan_progress: {
                                /** Format: uuid */
                                plan_id: string;
                                revision: number;
                                goal: string;
                                total: number;
                                completed: number;
                            } | null;
                            comparison: {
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
                                rubric: {
                                    version: string;
                                    /** @enum {string} */
                                    program: "legacy_internal" | "general_communication" | "ielts_academic";
                                    title: string;
                                    scale_min: number;
                                    scale_max: number;
                                    step: number;
                                    unit_label: string;
                                    /** @enum {string} */
                                    aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                    /** @enum {string} */
                                    review_status: "legacy" | "pending_specialist_review" | "approved";
                                };
                            } | null;
                        }[];
                        next_cursor: string | null;
                        measurement_options: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            assessed_at: string;
                            rubric_version: string;
                        }[];
                        can_manage: boolean;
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
    LearningCyclesController_createCheckpoint: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    baseline_assessment_id: string;
                    /** @enum {string} */
                    trigger_kind: "date" | "completed_lessons";
                    /** Format: date */
                    due_date: string | null;
                    completed_lessons: number | null;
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
                        student_name: string;
                        course_title: string;
                        /** Format: uuid */
                        baseline_assessment_id: string;
                        /** Format: date-time */
                        baseline_assessed_at: string;
                        rubric_version: string;
                        rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        /** Format: uuid */
                        plan_id: string | null;
                        /** @enum {string} */
                        trigger_kind: "date" | "completed_lessons";
                        /** Format: date */
                        due_date: string | null;
                        completed_lessons: number | null;
                        baseline_completed_count: number;
                        completed_since: number;
                        remaining_lessons: number | null;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        /** @enum {string} */
                        status: "upcoming" | "due" | "completed" | "cancelled";
                        /** Format: uuid */
                        completed_assessment_id: string | null;
                        cancellation_reason: string | null;
                        plan_progress: {
                            /** Format: uuid */
                            plan_id: string;
                            revision: number;
                            goal: string;
                            total: number;
                            completed: number;
                        } | null;
                        comparison: {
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
                            rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                        } | null;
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
    LearningCyclesController_due: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                role?: "student" | "teacher" | "admin";
                status?: "due" | "upcoming" | "all";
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
                            student_name: string;
                            course_title: string;
                            /** Format: uuid */
                            baseline_assessment_id: string;
                            /** Format: date-time */
                            baseline_assessed_at: string;
                            rubric_version: string;
                            rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            /** Format: uuid */
                            plan_id: string | null;
                            /** @enum {string} */
                            trigger_kind: "date" | "completed_lessons";
                            /** Format: date */
                            due_date: string | null;
                            completed_lessons: number | null;
                            baseline_completed_count: number;
                            completed_since: number;
                            remaining_lessons: number | null;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                            /** @enum {string} */
                            status: "upcoming" | "due" | "completed" | "cancelled";
                            /** Format: uuid */
                            completed_assessment_id: string | null;
                            cancellation_reason: string | null;
                            plan_progress: {
                                /** Format: uuid */
                                plan_id: string;
                                revision: number;
                                goal: string;
                                total: number;
                                completed: number;
                            } | null;
                            comparison: {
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
                                rubric: {
                                    version: string;
                                    /** @enum {string} */
                                    program: "legacy_internal" | "general_communication" | "ielts_academic";
                                    title: string;
                                    scale_min: number;
                                    scale_max: number;
                                    step: number;
                                    unit_label: string;
                                    /** @enum {string} */
                                    aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                    /** @enum {string} */
                                    review_status: "legacy" | "pending_specialist_review" | "approved";
                                };
                            } | null;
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
    LearningCyclesController_complete: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    assessment_id: string;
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
                        student_name: string;
                        course_title: string;
                        /** Format: uuid */
                        baseline_assessment_id: string;
                        /** Format: date-time */
                        baseline_assessed_at: string;
                        rubric_version: string;
                        rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        /** Format: uuid */
                        plan_id: string | null;
                        /** @enum {string} */
                        trigger_kind: "date" | "completed_lessons";
                        /** Format: date */
                        due_date: string | null;
                        completed_lessons: number | null;
                        baseline_completed_count: number;
                        completed_since: number;
                        remaining_lessons: number | null;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        /** @enum {string} */
                        status: "upcoming" | "due" | "completed" | "cancelled";
                        /** Format: uuid */
                        completed_assessment_id: string | null;
                        cancellation_reason: string | null;
                        plan_progress: {
                            /** Format: uuid */
                            plan_id: string;
                            revision: number;
                            goal: string;
                            total: number;
                            completed: number;
                        } | null;
                        comparison: {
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
                            rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                        } | null;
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
    LearningCyclesController_cancelCheckpoint: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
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
                        student_name: string;
                        course_title: string;
                        /** Format: uuid */
                        baseline_assessment_id: string;
                        /** Format: date-time */
                        baseline_assessed_at: string;
                        rubric_version: string;
                        rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        /** Format: uuid */
                        plan_id: string | null;
                        /** @enum {string} */
                        trigger_kind: "date" | "completed_lessons";
                        /** Format: date */
                        due_date: string | null;
                        completed_lessons: number | null;
                        baseline_completed_count: number;
                        completed_since: number;
                        remaining_lessons: number | null;
                        reason: string;
                        /** Format: date-time */
                        created_at: string;
                        /** @enum {string} */
                        status: "upcoming" | "due" | "completed" | "cancelled";
                        /** Format: uuid */
                        completed_assessment_id: string | null;
                        cancellation_reason: string | null;
                        plan_progress: {
                            /** Format: uuid */
                            plan_id: string;
                            revision: number;
                            goal: string;
                            total: number;
                            completed: number;
                        } | null;
                        comparison: {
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
                            rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                        } | null;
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
    GoalEvidenceController_lessonGoals: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        can_edit: boolean;
                        source: {
                            /** @enum {string} */
                            source_kind: "lesson" | "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            title: string;
                            submission_attempt_no: number | null;
                            source_excerpt: string;
                            source_score: number | null;
                            source_rubric_version?: string | null;
                            source_unit_label?: string | null;
                        } | null;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
                            evidence: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                /** Format: uuid */
                                activity_id: string;
                                source_version: number;
                                submission_attempt_no: number | null;
                                source_excerpt: string;
                                source_score: number | null;
                                source_rubric_version?: string | null;
                                source_unit_label?: string | null;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                comment: string;
                                /** Format: uuid */
                                recorded_by: string;
                                recorded_by_name: string;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                            can_record: boolean;
                        }[];
                        available_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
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
    GoalEvidenceController_putLesson: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    item_ids: string[];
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
                        can_edit: boolean;
                        source: {
                            /** @enum {string} */
                            source_kind: "lesson" | "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            title: string;
                            submission_attempt_no: number | null;
                            source_excerpt: string;
                            source_score: number | null;
                            source_rubric_version?: string | null;
                            source_unit_label?: string | null;
                        } | null;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
                            evidence: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                /** Format: uuid */
                                activity_id: string;
                                source_version: number;
                                submission_attempt_no: number | null;
                                source_excerpt: string;
                                source_score: number | null;
                                source_rubric_version?: string | null;
                                source_unit_label?: string | null;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                comment: string;
                                /** Format: uuid */
                                recorded_by: string;
                                recorded_by_name: string;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                            can_record: boolean;
                        }[];
                        available_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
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
    GoalEvidenceController_assignmentGoals: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        can_edit: boolean;
                        source: {
                            /** @enum {string} */
                            source_kind: "lesson" | "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            title: string;
                            submission_attempt_no: number | null;
                            source_excerpt: string;
                            source_score: number | null;
                            source_rubric_version?: string | null;
                            source_unit_label?: string | null;
                        } | null;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
                            evidence: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                /** Format: uuid */
                                activity_id: string;
                                source_version: number;
                                submission_attempt_no: number | null;
                                source_excerpt: string;
                                source_score: number | null;
                                source_rubric_version?: string | null;
                                source_unit_label?: string | null;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                comment: string;
                                /** Format: uuid */
                                recorded_by: string;
                                recorded_by_name: string;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                            can_record: boolean;
                        }[];
                        available_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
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
    GoalEvidenceController_putAssignment: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    item_ids: string[];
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
                        can_edit: boolean;
                        source: {
                            /** @enum {string} */
                            source_kind: "lesson" | "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            title: string;
                            submission_attempt_no: number | null;
                            source_excerpt: string;
                            source_score: number | null;
                            source_rubric_version?: string | null;
                            source_unit_label?: string | null;
                        } | null;
                        items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
                            evidence: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                /** Format: uuid */
                                source_id: string;
                                /** Format: uuid */
                                activity_id: string;
                                source_version: number;
                                submission_attempt_no: number | null;
                                source_excerpt: string;
                                source_score: number | null;
                                source_rubric_version?: string | null;
                                source_unit_label?: string | null;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                comment: string;
                                /** Format: uuid */
                                recorded_by: string;
                                recorded_by_name: string;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                            can_record: boolean;
                        }[];
                        available_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            /** Format: uuid */
                            plan_id: string;
                            plan_revision: number;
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
    GoalEvidenceController_evidence: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                itemId: string;
            };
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
                            item_id: string;
                            /** @enum {string} */
                            source_kind: "lesson" | "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            /** Format: uuid */
                            activity_id: string;
                            source_version: number;
                            submission_attempt_no: number | null;
                            source_excerpt: string;
                            source_score: number | null;
                            source_rubric_version?: string | null;
                            source_unit_label?: string | null;
                            /** @enum {string} */
                            attainment: "needs_practice" | "with_support" | "independent";
                            comment: string;
                            /** Format: uuid */
                            recorded_by: string;
                            recorded_by_name: string;
                            /** Format: date-time */
                            created_at: string;
                        }[];
                        next_cursor: string | null;
                        lineage: {
                            /** Format: uuid */
                            item_id: string;
                            /** Format: uuid */
                            plan_id: string;
                            revision: number;
                            objective: string;
                        }[];
                        lineage_truncated: boolean;
                        source_options: {
                            /** @enum {string} */
                            source_kind: "lesson" | "submission" | "assessment";
                            /** Format: uuid */
                            source_id: string;
                            source_version: number;
                            title: string;
                            submission_attempt_no: number | null;
                            source_excerpt: string;
                            source_score: number | null;
                            source_rubric_version?: string | null;
                            source_unit_label?: string | null;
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
    GoalEvidenceController_record: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    source_kind: "lesson" | "submission" | "assessment";
                    /** Format: uuid */
                    source_id: string;
                    source_version: number;
                    /** @enum {string} */
                    attainment: "needs_practice" | "with_support" | "independent";
                    comment: string;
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
                        /** @enum {string} */
                        source_kind: "lesson" | "submission" | "assessment";
                        /** Format: uuid */
                        source_id: string;
                        /** Format: uuid */
                        activity_id: string;
                        source_version: number;
                        submission_attempt_no: number | null;
                        source_excerpt: string;
                        source_score: number | null;
                        source_rubric_version?: string | null;
                        source_unit_label?: string | null;
                        /** @enum {string} */
                        attainment: "needs_practice" | "with_support" | "independent";
                        comment: string;
                        /** Format: uuid */
                        recorded_by: string;
                        recorded_by_name: string;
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
    AgendaController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        focus_prompt: string;
                        warmup_tasks: string;
                        student_questions: string;
                        can_edit_focus: boolean;
                        can_edit_questions: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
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
    AgendaController_put: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    focus_prompt?: string;
                    warmup_tasks?: string;
                    student_questions?: string;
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
                        focus_prompt: string;
                        warmup_tasks: string;
                        student_questions: string;
                        can_edit_focus: boolean;
                        can_edit_questions: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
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
            path: {
                id: string;
            };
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
                        error_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency";
                            learner_expression: string;
                            corrected_expression: string;
                            explanation: string;
                        }[];
                        takeaways: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            phrase: string;
                            usage_note: string;
                        }[];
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
            path: {
                id: string;
            };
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
                    /** @default [] */
                    error_items?: {
                        /** @enum {string} */
                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency";
                        learner_expression: string;
                        corrected_expression: string;
                        /** @default  */
                        explanation?: string;
                    }[];
                    /** @default [] */
                    takeaways?: {
                        phrase: string;
                        /** @default  */
                        usage_note?: string;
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
                        lesson_id: string;
                        /** Format: uuid */
                        teacher_id: string;
                        summary: string;
                        strengths: string;
                        improvements: string;
                        error_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency";
                            learner_expression: string;
                            corrected_expression: string;
                            explanation: string;
                        }[];
                        takeaways: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            phrase: string;
                            usage_note: string;
                        }[];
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
                            criterion_scores?: {
                                /** Format: uuid */
                                criterion_id: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                task_code: string;
                                criterion_code: string;
                                title: string;
                                score: number;
                                rationale: string;
                            }[];
                            rubric?: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            overall_score?: number | null;
                            /** @enum {string|null} */
                            cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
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
                    rubric_version: "internal-v1" | "general-comm-v1" | "ielts-academic-v1";
                    /** @default [] */
                    scores?: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        score: number;
                        /** @default  */
                        rationale?: string;
                    }[];
                    criterion_scores?: {
                        /** Format: uuid */
                        criterion_id: string;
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
                        criterion_scores?: {
                            /** Format: uuid */
                            criterion_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            score: number;
                            rationale: string;
                        }[];
                        rubric?: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        overall_score?: number | null;
                        /** @enum {string|null} */
                        cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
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
            path: {
                id: string;
            };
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
                        criterion_scores?: {
                            /** Format: uuid */
                            criterion_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            score: number;
                            rationale: string;
                        }[];
                        rubric?: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        overall_score?: number | null;
                        /** @enum {string|null} */
                        cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default [] */
                    scores?: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        score: number;
                        /** @default  */
                        rationale?: string;
                    }[];
                    criterion_scores?: {
                        /** Format: uuid */
                        criterion_id: string;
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
                        criterion_scores?: {
                            /** Format: uuid */
                            criterion_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            score: number;
                            rationale: string;
                        }[];
                        rubric?: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        overall_score?: number | null;
                        /** @enum {string|null} */
                        cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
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
            path: {
                id: string;
            };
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
                        criterion_scores?: {
                            /** Format: uuid */
                            criterion_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            score: number;
                            rationale: string;
                        }[];
                        rubric?: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        overall_score?: number | null;
                        /** @enum {string|null} */
                        cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                    /** @default [] */
                    scores?: {
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        score: number;
                        /** @default  */
                        rationale?: string;
                    }[];
                    criterion_scores?: {
                        /** Format: uuid */
                        criterion_id: string;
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
                        criterion_scores?: {
                            /** Format: uuid */
                            criterion_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            score: number;
                            rationale: string;
                        }[];
                        rubric?: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        overall_score?: number | null;
                        /** @enum {string|null} */
                        cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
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
                limit?: number;
                cursor?: string;
                status?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                                /** Format: uuid */
                                source_item_id: string | null;
                                target_score: number | null;
                                /** Format: date */
                                target_date: string | null;
                                goal_requirement?: {
                                    min_evidence_count: number;
                                    /** @enum {string} */
                                    required_attainment: "with_support" | "independent";
                                } | null;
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
    PlansController_create: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        source_item_id?: string | null;
                        /** @default null */
                        target_score?: number | null;
                        /**
                         * Format: date
                         * @default null
                         */
                        target_date?: string | null;
                        goal_requirement?: {
                            min_evidence_count: number;
                            /**
                             * @default independent
                             * @enum {string}
                             */
                            required_attainment?: "with_support" | "independent";
                        } | null;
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
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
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
    PlansController_createStarterDraft: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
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
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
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
            path: {
                id: string;
            };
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
                        /** Format: uuid */
                        source_item_id?: string | null;
                        /** @default null */
                        target_score?: number | null;
                        /**
                         * Format: date
                         * @default null
                         */
                        target_date?: string | null;
                        goal_requirement?: {
                            min_evidence_count: number;
                            /**
                             * @default independent
                             * @enum {string}
                             */
                            required_attainment?: "with_support" | "independent";
                        } | null;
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
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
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
            path: {
                id: string;
            };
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
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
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
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * @default pace_delay
                     * @enum {string}
                     */
                    mode?: "pace_delay" | "skill_gap" | "accelerated";
                    /** Format: uuid */
                    base_plan_id: string;
                    base_version: number;
                    reason: string;
                    shift_days?: number;
                    /** Format: date */
                    anchor_missing_dates_from?: string | null;
                    /** Format: uuid */
                    split_item_id?: string;
                    remedial_steps?: {
                        objective: string;
                        /** @default null */
                        target_score?: number | null;
                        /**
                         * Format: date
                         * @default null
                         */
                        target_date?: string | null;
                    }[];
                    advance_days?: number;
                    target_score_boost?: number;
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
                            /** Format: uuid */
                            source_item_id: string | null;
                            target_score: number | null;
                            /** Format: date */
                            target_date: string | null;
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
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
            query?: {
                enrollment_id?: string;
                lesson_id?: string;
                submission_state?: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired";
                focus_skill?: "listening" | "speaking" | "reading" | "writing";
                role?: "admin" | "teacher" | "student";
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
                            /** @enum {string} */
                            submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired";
                            /** Format: date-time */
                            action_due_at: string;
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            lesson_id: string | null;
                            /** Format: uuid */
                            teacher_id: string;
                            /** @enum {string|null} */
                            focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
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
                    /** @enum {string|null} */
                    focus_skill?: "listening" | "speaking" | "reading" | "writing" | null;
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
                        /** @enum {string} */
                        submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired";
                        /** Format: date-time */
                        action_due_at: string;
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        teacher_id: string;
                        /** @enum {string|null} */
                        focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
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
            path: {
                id: string;
            };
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
                        submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired";
                        /** Format: date-time */
                        action_due_at: string;
                        /** Format: uuid */
                        id: string;
                        /** Format: uuid */
                        enrollment_id: string;
                        /** Format: uuid */
                        lesson_id: string | null;
                        /** Format: uuid */
                        teacher_id: string;
                        /** @enum {string|null} */
                        focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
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
            path: {
                id: string;
            };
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
                        attempt_no: number;
                        /** Format: uuid */
                        revision_request_id: string | null;
                        revision_instructions: string | null;
                        /** Format: date-time */
                        revision_due_at: string | null;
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
            path: {
                id: string;
            };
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
                        attempt_no: number;
                        /** Format: uuid */
                        revision_request_id: string | null;
                        revision_instructions: string | null;
                        /** Format: date-time */
                        revision_due_at: string | null;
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
                        attempt_no: number;
                        /** Format: uuid */
                        revision_request_id: string | null;
                        revision_instructions: string | null;
                        /** Format: date-time */
                        revision_due_at: string | null;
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
            path: {
                id: string;
            };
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
                        attempt_no: number;
                        /** Format: uuid */
                        revision_request_id: string | null;
                        revision_instructions: string | null;
                        /** Format: date-time */
                        revision_due_at: string | null;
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
    AttachmentsController_listForAssignment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                            owner_kind: "assignment" | "submission";
                            /** Format: uuid */
                            owner_id: string;
                            /** Format: uuid */
                            assignment_id: string;
                            file_name: string;
                            mime_type: string;
                            size_bytes: number;
                            sha256: string;
                            /** Format: uuid */
                            uploaded_by: string;
                            /** Format: date-time */
                            created_at: string;
                            content_url: string;
                            download_url: string;
                            can_delete: boolean;
                        }[];
                        max_attachments: number;
                        max_upload_bytes: number;
                        storage_enabled: boolean;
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
    AttachmentsController_uploadForAssignment: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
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
                        /** @enum {string} */
                        owner_kind: "assignment" | "submission";
                        /** Format: uuid */
                        owner_id: string;
                        /** Format: uuid */
                        assignment_id: string;
                        file_name: string;
                        mime_type: string;
                        size_bytes: number;
                        sha256: string;
                        /** Format: uuid */
                        uploaded_by: string;
                        /** Format: date-time */
                        created_at: string;
                        content_url: string;
                        download_url: string;
                        can_delete: boolean;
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
    AttachmentsController_listForSubmission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                            owner_kind: "assignment" | "submission";
                            /** Format: uuid */
                            owner_id: string;
                            /** Format: uuid */
                            assignment_id: string;
                            file_name: string;
                            mime_type: string;
                            size_bytes: number;
                            sha256: string;
                            /** Format: uuid */
                            uploaded_by: string;
                            /** Format: date-time */
                            created_at: string;
                            content_url: string;
                            download_url: string;
                            can_delete: boolean;
                        }[];
                        max_attachments: number;
                        max_upload_bytes: number;
                        storage_enabled: boolean;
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
    AttachmentsController_uploadForSubmission: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    file: string;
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
                        /** @enum {string} */
                        owner_kind: "assignment" | "submission";
                        /** Format: uuid */
                        owner_id: string;
                        /** Format: uuid */
                        assignment_id: string;
                        file_name: string;
                        mime_type: string;
                        size_bytes: number;
                        sha256: string;
                        /** Format: uuid */
                        uploaded_by: string;
                        /** Format: date-time */
                        created_at: string;
                        content_url: string;
                        download_url: string;
                        can_delete: boolean;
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
    AttachmentsController_downloadContent: {
        parameters: {
            query?: {
                download?: "0" | "1" | "true" | "false";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Attachment file bytes */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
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
    AttachmentsController_remove: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted */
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
    ProgressController_get: {
        parameters: {
            query?: {
                rubric_version?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                        rubric?: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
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
                            rescheduled?: number;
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
            path: {
                id: string;
            };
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
                            goal_requirement: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                            qualifying_evidence_count: number;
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
                        prior_completed_count: number;
                        /** @enum {string|null} */
                        suggested_mode: "pace_delay" | "skill_gap" | "accelerated" | null;
                        learning_pace?: {
                            on_time_completed: number;
                            late_completed: number;
                            /** @enum {string} */
                            status: "fast" | "on_track" | "slow" | "insufficient_data";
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
    StageProgressController_put: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
                itemId: string;
            };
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
            path: {
                id: string;
            };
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
            path: {
                id: string;
            };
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
                role?: "admin" | "teacher" | "student";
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
                        student_cancelled?: number;
                        completion_rate: number | null;
                        teacher_completion_rate?: number | null;
                        feedback_count: number | null;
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
    QualityController_overview: {
        parameters: {
            query: {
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
                        /** Format: date-time */
                        from: string;
                        /** Format: date-time */
                        to: string;
                        /** Format: date-time */
                        as_of: string;
                        /** @enum {number} */
                        minimum_feedback_count: 3;
                        items: {
                            /** Format: uuid */
                            teacher_id: string;
                            display_name: string;
                            completed: number;
                            no_show: number;
                            cancelled: number;
                            student_cancelled: number;
                            pending_overdue: number;
                            completion_rate: number | null;
                            teacher_completion_rate: number | null;
                            feedback_count: number | null;
                            feedback_rate: number | null;
                            average_satisfaction: number | null;
                            average_content_fit: number | null;
                            insufficient_data: boolean;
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
    QualityController_feedbackInbox: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                teacher_id?: string;
                max_rating?: number;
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
                            lesson_id: string;
                            /** Format: uuid */
                            teacher_id: string;
                            teacher_name: string;
                            /** Format: uuid */
                            student_id: string;
                            student_name: string;
                            satisfaction: number;
                            content_fit: number;
                            comment: string;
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
    TeachingContextController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        student_name: string;
                        target_description: string;
                        /** Format: uuid */
                        mentor_id: string;
                        mentor_name: string;
                        current_plan: {
                            plan: {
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
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                            };
                            progress: {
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
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                    qualifying_evidence_count: number;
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
                                prior_completed_count: number;
                                /** @enum {string|null} */
                                suggested_mode: "pace_delay" | "skill_gap" | "accelerated" | null;
                                learning_pace?: {
                                    on_time_completed: number;
                                    late_completed: number;
                                    /** @enum {string} */
                                    status: "fast" | "on_track" | "slow" | "insufficient_data";
                                };
                            };
                        } | null;
                        latest_assessment: {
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
                            criterion_scores?: {
                                /** Format: uuid */
                                criterion_id: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                task_code: string;
                                criterion_code: string;
                                title: string;
                                score: number;
                                rationale: string;
                            }[];
                            rubric?: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            overall_score?: number | null;
                            /** @enum {string|null} */
                            cefr_level?: "Pre-A1" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | null;
                        } | null;
                        recent_lessons: {
                            /** Format: uuid */
                            id: string;
                            /** Format: date-time */
                            starts_at: string;
                            /** Format: date-time */
                            ends_at: string;
                            teacher_name: string;
                            note: {
                                /** Format: uuid */
                                lesson_id: string;
                                /** Format: uuid */
                                teacher_id: string;
                                summary: string;
                                strengths: string;
                                improvements: string;
                                error_items: {
                                    /** Format: uuid */
                                    id: string;
                                    sequence_no: number;
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency";
                                    learner_expression: string;
                                    corrected_expression: string;
                                    explanation: string;
                                }[];
                                takeaways: {
                                    /** Format: uuid */
                                    id: string;
                                    sequence_no: number;
                                    phrase: string;
                                    usage_note: string;
                                }[];
                                version: number;
                                /** Format: date-time */
                                updated_at: string;
                            };
                        }[];
                        recent_practice_summary: {
                            total_sessions: number;
                            completed_sessions: number;
                            due_review_count: number;
                            mastered_review_count: number;
                            skill_breakdown: {
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                session_count: number;
                                latest_band_estimate: number | null;
                            }[];
                            recurring_error_categories: string[];
                            recent_sessions: {
                                /** Format: uuid */
                                id: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                /** @enum {string} */
                                mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                topic_title: string;
                                /** @enum {string} */
                                status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                                attempts_count: number;
                                latest_band_estimate: number | null;
                                /** Format: date-time */
                                created_at: string;
                            }[];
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
    RubricsController_list: {
        parameters: {
            query?: {
                include_inactive?: "true" | "false";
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
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                            source_reference: string;
                            active: boolean;
                            criteria: {
                                /** Format: uuid */
                                id: string;
                                rubric_version: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                task_code: string;
                                criterion_code: string;
                                title: string;
                                description: string;
                                display_order: number;
                                weight: number;
                            }[];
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
    RubricsController_approve: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                version: string;
            };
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
                        version: string;
                        /** @enum {string} */
                        program: "legacy_internal" | "general_communication" | "ielts_academic";
                        title: string;
                        scale_min: number;
                        scale_max: number;
                        step: number;
                        unit_label: string;
                        /** @enum {string} */
                        aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                        /** @enum {string} */
                        review_status: "legacy" | "pending_specialist_review" | "approved";
                        source_reference: string;
                        active: boolean;
                        criteria: {
                            /** Format: uuid */
                            id: string;
                            rubric_version: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            description: string;
                            display_order: number;
                            weight: number;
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
    KanbanController_getBoard: {
        parameters: {
            query?: {
                include_archived?: "true" | "false";
            };
            header?: never;
            path: {
                id: string;
            };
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
                        /** @enum {string} */
                        enrollment_status: "active" | "paused" | "closed";
                        /** @enum {string} */
                        onboarding_policy: "flexible" | "diagnostic_required";
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                        can_edit: boolean;
                        roadmap_ready: boolean;
                        ai_ready: boolean;
                        /** @enum {string|null} */
                        ai_block_reason: "ai_disabled" | "consent_required" | "enrollment_paused" | "enrollment_closed" | null;
                        wip_limit: number;
                        published_plan: {
                            /** Format: uuid */
                            id: string;
                            revision: number;
                            goal: string;
                        } | null;
                        plan_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                        }[];
                        cards: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            origin: "roadmap" | "teacher" | "ai" | "personal";
                            /** @enum {string|null} */
                            source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                            source_ref_id: string | null;
                            /** @enum {string} */
                            column_status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                            position: number;
                            title: string;
                            notes: string;
                            /** @enum {string|null} */
                            skill: "listening" | "speaking" | "reading" | "writing" | null;
                            /** @enum {string} */
                            priority: "low" | "normal" | "high";
                            /** Format: date */
                            due_date: string | null;
                            /** Format: uuid */
                            linked_plan_item_id: string | null;
                            /** Format: date-time */
                            archived_at: string | null;
                            /** Format: date-time */
                            dismissed_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                            allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                            cta_path: string | null;
                            /** @enum {string|null} */
                            stage_status: "not_started" | "in_progress" | "completed" | null;
                            evidence_count: number | null;
                            min_evidence_count: number | null;
                            /** @enum {string|null} */
                            submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                            assignment_score: number | null;
                            /** @enum {string|null} */
                            ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                            due_review_count: number | null;
                            subtask_done_count: number;
                            subtask_total_count: number;
                            subtasks: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                card_id: string;
                                title: string;
                                is_done: boolean;
                                position: number;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        }[];
                        summary: {
                            total: number;
                            todo: number;
                            in_progress: number;
                            in_review: number;
                            done: number;
                            archived: number;
                        };
                        /** Format: date-time */
                        last_ai_synced_at: string | null;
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
    KanbanController_createCard: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title: string;
                    /** @default  */
                    notes?: string;
                    /**
                     * @default todo
                     * @enum {string}
                     */
                    column_status?: "todo" | "in_progress" | "in_review" | "done";
                    /**
                     * @default null
                     * @enum {string|null}
                     */
                    skill?: "listening" | "speaking" | "reading" | "writing" | null;
                    /**
                     * @default normal
                     * @enum {string}
                     */
                    priority?: "low" | "normal" | "high";
                    /**
                     * Format: date
                     * @default null
                     */
                    due_date?: string | null;
                    /**
                     * Format: uuid
                     * @default null
                     */
                    linked_plan_item_id?: string | null;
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
                        /** @enum {string} */
                        origin: "roadmap" | "teacher" | "ai" | "personal";
                        /** @enum {string|null} */
                        source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                        source_ref_id: string | null;
                        /** @enum {string} */
                        column_status: "todo" | "in_progress" | "in_review" | "done";
                        /** @enum {string} */
                        stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                        position: number;
                        title: string;
                        notes: string;
                        /** @enum {string|null} */
                        skill: "listening" | "speaking" | "reading" | "writing" | null;
                        /** @enum {string} */
                        priority: "low" | "normal" | "high";
                        /** Format: date */
                        due_date: string | null;
                        /** Format: uuid */
                        linked_plan_item_id: string | null;
                        /** Format: date-time */
                        archived_at: string | null;
                        /** Format: date-time */
                        dismissed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                        cta_path: string | null;
                        /** @enum {string|null} */
                        stage_status: "not_started" | "in_progress" | "completed" | null;
                        evidence_count: number | null;
                        min_evidence_count: number | null;
                        /** @enum {string|null} */
                        submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                        assignment_score: number | null;
                        /** @enum {string|null} */
                        ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                        due_review_count: number | null;
                        subtask_done_count: number;
                        subtask_total_count: number;
                        subtasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            card_id: string;
                            title: string;
                            is_done: boolean;
                            position: number;
                            /** Format: date-time */
                            created_at: string;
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
    KanbanController_syncAi: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** @enum {string} */
                        enrollment_status: "active" | "paused" | "closed";
                        /** @enum {string} */
                        onboarding_policy: "flexible" | "diagnostic_required";
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                        can_edit: boolean;
                        roadmap_ready: boolean;
                        ai_ready: boolean;
                        /** @enum {string|null} */
                        ai_block_reason: "ai_disabled" | "consent_required" | "enrollment_paused" | "enrollment_closed" | null;
                        wip_limit: number;
                        published_plan: {
                            /** Format: uuid */
                            id: string;
                            revision: number;
                            goal: string;
                        } | null;
                        plan_items: {
                            /** Format: uuid */
                            id: string;
                            sequence_no: number;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            objective: string;
                        }[];
                        cards: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            origin: "roadmap" | "teacher" | "ai" | "personal";
                            /** @enum {string|null} */
                            source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                            source_ref_id: string | null;
                            /** @enum {string} */
                            column_status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                            position: number;
                            title: string;
                            notes: string;
                            /** @enum {string|null} */
                            skill: "listening" | "speaking" | "reading" | "writing" | null;
                            /** @enum {string} */
                            priority: "low" | "normal" | "high";
                            /** Format: date */
                            due_date: string | null;
                            /** Format: uuid */
                            linked_plan_item_id: string | null;
                            /** Format: date-time */
                            archived_at: string | null;
                            /** Format: date-time */
                            dismissed_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                            allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                            cta_path: string | null;
                            /** @enum {string|null} */
                            stage_status: "not_started" | "in_progress" | "completed" | null;
                            evidence_count: number | null;
                            min_evidence_count: number | null;
                            /** @enum {string|null} */
                            submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                            assignment_score: number | null;
                            /** @enum {string|null} */
                            ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                            due_review_count: number | null;
                            subtask_done_count: number;
                            subtask_total_count: number;
                            subtasks: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                card_id: string;
                                title: string;
                                is_done: boolean;
                                position: number;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        }[];
                        summary: {
                            total: number;
                            todo: number;
                            in_progress: number;
                            in_review: number;
                            done: number;
                            archived: number;
                        };
                        /** Format: date-time */
                        last_ai_synced_at: string | null;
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
    KanbanController_deleteCard: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                cardId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted */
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
    KanbanController_updateCard: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                cardId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    notes?: string;
                    /** @enum {string|null} */
                    skill?: "listening" | "speaking" | "reading" | "writing" | null;
                    /** @enum {string} */
                    priority?: "low" | "normal" | "high";
                    /** Format: date */
                    due_date?: string | null;
                    /** Format: uuid */
                    linked_plan_item_id?: string | null;
                    dismissed?: boolean;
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
                        /** @enum {string} */
                        origin: "roadmap" | "teacher" | "ai" | "personal";
                        /** @enum {string|null} */
                        source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                        source_ref_id: string | null;
                        /** @enum {string} */
                        column_status: "todo" | "in_progress" | "in_review" | "done";
                        /** @enum {string} */
                        stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                        position: number;
                        title: string;
                        notes: string;
                        /** @enum {string|null} */
                        skill: "listening" | "speaking" | "reading" | "writing" | null;
                        /** @enum {string} */
                        priority: "low" | "normal" | "high";
                        /** Format: date */
                        due_date: string | null;
                        /** Format: uuid */
                        linked_plan_item_id: string | null;
                        /** Format: date-time */
                        archived_at: string | null;
                        /** Format: date-time */
                        dismissed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                        cta_path: string | null;
                        /** @enum {string|null} */
                        stage_status: "not_started" | "in_progress" | "completed" | null;
                        evidence_count: number | null;
                        min_evidence_count: number | null;
                        /** @enum {string|null} */
                        submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                        assignment_score: number | null;
                        /** @enum {string|null} */
                        ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                        due_review_count: number | null;
                        subtask_done_count: number;
                        subtask_total_count: number;
                        subtasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            card_id: string;
                            title: string;
                            is_done: boolean;
                            position: number;
                            /** Format: date-time */
                            created_at: string;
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
    KanbanController_moveCard: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                cardId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    column_status: "todo" | "in_progress" | "in_review" | "done";
                    /** Format: uuid */
                    prev_card_id?: string | null;
                    /** Format: uuid */
                    next_card_id?: string | null;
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
                        card: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            origin: "roadmap" | "teacher" | "ai" | "personal";
                            /** @enum {string|null} */
                            source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                            source_ref_id: string | null;
                            /** @enum {string} */
                            column_status: "todo" | "in_progress" | "in_review" | "done";
                            /** @enum {string} */
                            stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                            position: number;
                            title: string;
                            notes: string;
                            /** @enum {string|null} */
                            skill: "listening" | "speaking" | "reading" | "writing" | null;
                            /** @enum {string} */
                            priority: "low" | "normal" | "high";
                            /** Format: date */
                            due_date: string | null;
                            /** Format: uuid */
                            linked_plan_item_id: string | null;
                            /** Format: date-time */
                            archived_at: string | null;
                            /** Format: date-time */
                            dismissed_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                            allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                            cta_path: string | null;
                            /** @enum {string|null} */
                            stage_status: "not_started" | "in_progress" | "completed" | null;
                            evidence_count: number | null;
                            min_evidence_count: number | null;
                            /** @enum {string|null} */
                            submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                            assignment_score: number | null;
                            /** @enum {string|null} */
                            ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                            due_review_count: number | null;
                            subtask_done_count: number;
                            subtask_total_count: number;
                            subtasks: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                card_id: string;
                                title: string;
                                is_done: boolean;
                                position: number;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        };
                        affected_positions: {
                            /** Format: uuid */
                            id: string;
                            position: number;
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
    KanbanController_archiveCard: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                cardId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version?: number;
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
                        /** @enum {string} */
                        origin: "roadmap" | "teacher" | "ai" | "personal";
                        /** @enum {string|null} */
                        source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                        source_ref_id: string | null;
                        /** @enum {string} */
                        column_status: "todo" | "in_progress" | "in_review" | "done";
                        /** @enum {string} */
                        stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                        position: number;
                        title: string;
                        notes: string;
                        /** @enum {string|null} */
                        skill: "listening" | "speaking" | "reading" | "writing" | null;
                        /** @enum {string} */
                        priority: "low" | "normal" | "high";
                        /** Format: date */
                        due_date: string | null;
                        /** Format: uuid */
                        linked_plan_item_id: string | null;
                        /** Format: date-time */
                        archived_at: string | null;
                        /** Format: date-time */
                        dismissed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                        cta_path: string | null;
                        /** @enum {string|null} */
                        stage_status: "not_started" | "in_progress" | "completed" | null;
                        evidence_count: number | null;
                        min_evidence_count: number | null;
                        /** @enum {string|null} */
                        submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                        assignment_score: number | null;
                        /** @enum {string|null} */
                        ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                        due_review_count: number | null;
                        subtask_done_count: number;
                        subtask_total_count: number;
                        subtasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            card_id: string;
                            title: string;
                            is_done: boolean;
                            position: number;
                            /** Format: date-time */
                            created_at: string;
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
    KanbanController_restoreCard: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                cardId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version?: number;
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
                        /** @enum {string} */
                        origin: "roadmap" | "teacher" | "ai" | "personal";
                        /** @enum {string|null} */
                        source_ref_type: "plan_item" | "assignment" | "ai_recommendation" | "fsrs_due" | null;
                        source_ref_id: string | null;
                        /** @enum {string} */
                        column_status: "todo" | "in_progress" | "in_review" | "done";
                        /** @enum {string} */
                        stored_column_status: "todo" | "in_progress" | "in_review" | "done";
                        position: number;
                        title: string;
                        notes: string;
                        /** @enum {string|null} */
                        skill: "listening" | "speaking" | "reading" | "writing" | null;
                        /** @enum {string} */
                        priority: "low" | "normal" | "high";
                        /** Format: date */
                        due_date: string | null;
                        /** Format: uuid */
                        linked_plan_item_id: string | null;
                        /** Format: date-time */
                        archived_at: string | null;
                        /** Format: date-time */
                        dismissed_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        allowed_target_columns: ("todo" | "in_progress" | "in_review" | "done")[];
                        cta_path: string | null;
                        /** @enum {string|null} */
                        stage_status: "not_started" | "in_progress" | "completed" | null;
                        evidence_count: number | null;
                        min_evidence_count: number | null;
                        /** @enum {string|null} */
                        submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired" | null;
                        assignment_score: number | null;
                        /** @enum {string|null} */
                        ai_session_status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired" | null;
                        due_review_count: number | null;
                        subtask_done_count: number;
                        subtask_total_count: number;
                        subtasks: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            card_id: string;
                            title: string;
                            is_done: boolean;
                            position: number;
                            /** Format: date-time */
                            created_at: string;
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
    KanbanController_createSubtask: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                cardId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title: string;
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
                        card_id: string;
                        title: string;
                        is_done: boolean;
                        position: number;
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
    KanbanController_deleteSubtask: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                subtaskId: string;
                cardId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Deleted */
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
    KanbanController_updateSubtask: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                subtaskId: string;
                cardId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    is_done?: boolean;
                    position?: number;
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
                        card_id: string;
                        title: string;
                        is_done: boolean;
                        position: number;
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
    TeacherDashboardController_overview: {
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
                        /** Format: date-time */
                        as_of: string;
                        /** Format: date */
                        today: string;
                        counts: {
                            active_students: number;
                            active_enrollments: number;
                            lessons_today: number;
                            overdue_lessons: number;
                            missing_meeting_links: number;
                            pending_grading: number;
                            awaiting_onboarding: number;
                            due_reassessments: number;
                            pending_ai_jobs: number;
                        };
                        lessons_today: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                /** Format: date-time */
                                starts_at: string;
                                /** Format: date-time */
                                ends_at: string;
                                /** @enum {string} */
                                status: "scheduled" | "completed" | "no_show" | "teacher_no_show";
                                /** @enum {string} */
                                lesson_kind: "diagnostic" | "regular";
                                /** Format: uri */
                                meeting_url: string | null;
                                has_notes: boolean;
                            }[];
                        };
                        overdue_lessons: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                /** Format: date-time */
                                starts_at: string;
                                /** Format: date-time */
                                ends_at: string;
                                /** @enum {string} */
                                status: "scheduled" | "completed" | "no_show" | "teacher_no_show";
                                /** @enum {string} */
                                lesson_kind: "diagnostic" | "regular";
                                /** Format: uri */
                                meeting_url: string | null;
                                has_notes: boolean;
                            }[];
                        };
                        missing_meeting_link_lessons: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                /** Format: date-time */
                                starts_at: string;
                                /** Format: date-time */
                                ends_at: string;
                                /** @enum {string} */
                                status: "scheduled" | "completed" | "no_show" | "teacher_no_show";
                                /** @enum {string} */
                                lesson_kind: "diagnostic" | "regular";
                                /** Format: uri */
                                meeting_url: string | null;
                                has_notes: boolean;
                            }[];
                        };
                        pending_grading_assignments: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                title: string;
                                /** @enum {string|null} */
                                focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                                /** Format: date-time */
                                submitted_at: string;
                                /** Format: date-time */
                                due_at: string;
                                /** Format: date-time */
                                action_due_at: string;
                            }[];
                        };
                        awaiting_onboarding_enrollments: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                /** @enum {string} */
                                onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        };
                        due_reassessments: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                reason: string;
                                /** @enum {string} */
                                trigger_kind: "date" | "completed_lessons";
                                /** Format: date */
                                due_date: string | null;
                                completed_lessons: number | null;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        };
                        pending_ai_jobs: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                /** Format: uuid */
                                student_id: string;
                                student_name: string;
                                course_title: string;
                                /** @enum {string} */
                                task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                                /** @enum {string} */
                                status: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                                /** Format: date-time */
                                created_at: string;
                            }[];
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
    TeacherSnippetsController_list: {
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
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            teacher_id: string;
                            title: string;
                            body: string;
                            /** @enum {string|null} */
                            skill: "listening" | "speaking" | "reading" | "writing" | null;
                            category: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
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
    TeacherSnippetsController_create: {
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
                    title: string;
                    body: string;
                    /** @enum {string|null} */
                    skill?: "listening" | "speaking" | "reading" | "writing" | null;
                    category?: string | null;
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
                        title: string;
                        body: string;
                        /** @enum {string|null} */
                        skill: "listening" | "speaking" | "reading" | "writing" | null;
                        category: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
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
    TeacherSnippetsController_remove: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
            /** @description Feedback snippet deleted */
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
    TeacherSnippetsController_patch: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    title?: string;
                    body?: string;
                    /** @enum {string|null} */
                    skill?: "listening" | "speaking" | "reading" | "writing" | null;
                    category?: string | null;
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
                        title: string;
                        body: string;
                        /** @enum {string|null} */
                        skill: "listening" | "speaking" | "reading" | "writing" | null;
                        category: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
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
    TeacherWorkspaceController_roster: {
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
                        /** Format: date-time */
                        as_of: string;
                        counts: {
                            total: number;
                            active: number;
                            at_risk: number;
                            low_credits: number;
                            unbooked_over_7d: number;
                            overdue_assignments: number;
                            due_reassessments: number;
                            awaiting_onboarding: number;
                            closed: number;
                        };
                        items: {
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            student_name: string;
                            /** Format: uuid */
                            mentor_id: string;
                            /** Format: uuid */
                            course_id: string;
                            course_title: string;
                            package_units: number;
                            /** @enum {string} */
                            onboarding_policy: "flexible" | "diagnostic_required";
                            /** @enum {string} */
                            onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                            /** @enum {string} */
                            status: "active" | "paused" | "closed";
                            version: number;
                            available_lesson_units: number;
                            booked_lesson_units: number;
                            completed_lessons_count: number;
                            /** Format: date-time */
                            last_completed_lesson_at: string | null;
                            /** Format: date-time */
                            next_scheduled_lesson_at: string | null;
                            days_since_last_lesson: number | null;
                            overdue_assignments_count: number;
                            pending_grading_count: number;
                            reassessment_due: boolean;
                            risk_flags: ("low_credits" | "unbooked_over_7d" | "overdue_assignments" | "reassessment_due")[];
                            /** Format: date-time */
                            created_at: string;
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
    TeacherWorkspaceController_teachingSummary: {
        parameters: {
            query?: {
                month?: string;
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
                        month: string;
                        /** @enum {string} */
                        timezone: "Asia/Ho_Chi_Minh";
                        completed_lessons: number;
                        taught_hours: number;
                        upcoming_scheduled_lessons: number;
                        upcoming_booked_hours: number;
                        overdue_unconfirmed_lessons: number;
                        no_show_lessons: number;
                        cancelled_lessons: number;
                        completed_missing_notes: number;
                        hourly_rate_vnd?: number;
                        estimated_payout_vnd?: number;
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
    TeacherWorkspaceController_gradingQueue: {
        parameters: {
            query?: {
                focus_skill?: "listening" | "speaking" | "reading" | "writing";
                enrollment_id?: string;
                limit?: number;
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
                        total_pending: number;
                        items: {
                            /** Format: uuid */
                            assignment_id: string;
                            /** Format: uuid */
                            submission_id: string;
                            submission_version: number;
                            attempt_no: number;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            student_name: string;
                            course_title: string;
                            title: string;
                            instructions: string;
                            /** @enum {string|null} */
                            focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                            /** Format: date-time */
                            submitted_at: string;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: date-time */
                            action_due_at: string;
                            answer_text: string;
                            answer_url: string | null;
                            can_review: boolean;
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
    AdminPayrollController_teachingSummary: {
        parameters: {
            query?: {
                month?: string;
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
                        month: string;
                        /** @enum {string} */
                        timezone: "Asia/Ho_Chi_Minh";
                        items: {
                            /** Format: uuid */
                            teacher_id: string;
                            display_name: string;
                            completed_lessons: number;
                            taught_hours: number;
                            hourly_rate_vnd: number | null;
                            estimated_payout_vnd: number | null;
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
    AiController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                enrollment_id?: string;
                assignment_id?: string;
                task_kind?: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                status?: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                role?: "admin" | "teacher" | "student";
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
                            requested_by: string;
                            /** @enum {string} */
                            task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                            context_hash: string;
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                            provider: string;
                            model: string;
                            input_payload: {
                                /** @enum {number} */
                                schema_version: 1;
                                /** @enum {string} */
                                task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                                /** Format: uuid */
                                enrollment_id: string;
                                scope_label: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                rubric_version: string;
                                rubric_meta: {
                                    title: string;
                                    scale_min: number;
                                    scale_max: number;
                                    step: number;
                                    unit_label: string;
                                    /** @enum {string} */
                                    aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                };
                                rubric_criteria: {
                                    criterion_code: string;
                                    title: string;
                                    description: string;
                                    scale_min: number;
                                    scale_max: number;
                                    step: number;
                                }[];
                                student_target_description: string;
                                plan_snapshot: {
                                    /** Format: uuid */
                                    plan_id: string;
                                    revision: number;
                                    version: number;
                                    goal: string;
                                    items: {
                                        /** Format: uuid */
                                        item_id: string;
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        objective: string;
                                        target_score: number | null;
                                        /** Format: date */
                                        target_date: string | null;
                                        /** @enum {string} */
                                        stage_status: "not_started" | "in_progress" | "completed";
                                        goal_requirement: {
                                            min_evidence_count: number;
                                            /** @enum {string} */
                                            required_attainment: "with_support" | "independent";
                                        } | null;
                                    }[];
                                } | null;
                                goal_evidence_excerpts: {
                                    /** Format: uuid */
                                    item_id: string;
                                    /** @enum {string} */
                                    attainment: "needs_practice" | "with_support" | "independent";
                                    /** @enum {string} */
                                    source_kind: "lesson" | "submission" | "assessment";
                                    source_excerpt: string;
                                    comment: string;
                                }[];
                                assignment: {
                                    /** Format: uuid */
                                    id: string;
                                    title: string;
                                    instructions: string;
                                    /** @enum {string|null} */
                                    writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                    chart_context: string | null;
                                } | null;
                                submission: {
                                    /** Format: uuid */
                                    id: string;
                                    version: number;
                                    attempt_no: number;
                                    answer_text: string;
                                    answer_truncated: boolean;
                                    original_char_count: number;
                                    /** Format: uuid */
                                    mentor_id: string;
                                } | null;
                                /** @enum {string|null} */
                                focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                                teacher_guidance: string | null;
                                knowledge_graph_snapshot?: {
                                    skill_summary: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        /** @enum {string} */
                                        mastery_state: "mastered" | "in_progress" | "weak" | "unassessed";
                                        /** @enum {string} */
                                        score_bucket: "low" | "mid" | "high" | "unassessed";
                                        at_risk_cards: number;
                                    }[];
                                    weak_criteria: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        criterion_code: string;
                                        title: string;
                                    }[];
                                    recurring_errors: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        category: string;
                                        pattern: string;
                                        count: number;
                                    }[];
                                    at_risk_fsrs_topics: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        category: string;
                                        /** @enum {string} */
                                        risk_bucket: "due_now" | "at_risk";
                                        label: string;
                                    }[];
                                    mastered_highlights: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        label: string;
                                    }[];
                                } | null;
                                source_snapshot: {
                                    /** Format: uuid */
                                    mentor_id: string;
                                    /** Format: uuid */
                                    plan_id: string | null;
                                    plan_version: number | null;
                                    /** @enum {string|null} */
                                    plan_status: "draft" | "published" | "retired" | null;
                                    /** Format: uuid */
                                    submission_id: string | null;
                                    submission_version: number | null;
                                    submission_reviewed: boolean | null;
                                    consent_version?: number;
                                };
                            };
                            output_payload: {
                                /** @enum {string} */
                                task_kind: "writing_review";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                band_score: number | null;
                                assignment_score_percent: number;
                                suggested_score: number;
                                scale_note: string;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                improvements: string[];
                                suggested_feedback: string;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                task_kind: "assignment_suggestion";
                                title: string;
                                instructions: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                /** @enum {string|null} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                suggested_due_days: number;
                                linked_goal_item_ids: string[];
                                rationale: string;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                task_kind: "plan_adaptation_suggestion";
                                /** Format: uuid */
                                base_plan_id: string;
                                goal: string;
                                summary_rationale: string;
                                items: {
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                    change_reason: string;
                                }[];
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            error_code: string | null;
                            error_message: string | null;
                            attempt_count: number;
                            /** Format: date-time */
                            started_at: string | null;
                            /** Format: date-time */
                            finished_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                            decision: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                job_id: string;
                                /** Format: uuid */
                                decided_by: string;
                                /** @enum {string} */
                                decision: "accepted" | "accepted_with_edits" | "rejected";
                                target_entity_type: string | null;
                                /** Format: uuid */
                                target_entity_id: string | null;
                                applied_payload: {
                                    title?: string;
                                    instructions?: string;
                                    /** Format: date-time */
                                    due_at?: string;
                                    /** Format: uuid */
                                    lesson_id?: string | null;
                                    linked_goal_item_ids?: string[];
                                    goal?: string;
                                    revision?: number;
                                    items?: {
                                        /** Format: uuid */
                                        source_item_id: string | null;
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        objective: string;
                                        target_score: number | null;
                                        /** Format: date */
                                        target_date: string | null;
                                        goal_requirement?: {
                                            min_evidence_count: number;
                                            /** @enum {string} */
                                            required_attainment: "with_support" | "independent";
                                        } | null;
                                    }[];
                                    score?: number;
                                    feedback?: string;
                                    band_score?: number | null;
                                    rubric_version?: string;
                                } | null;
                                reason: string;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                            student_display_name?: string;
                            course_title_snapshot?: string;
                        }[];
                        next_cursor: string | null;
                        ai_enabled: boolean;
                        /** @enum {string} */
                        execution_mode: "fixture" | "live" | "disabled";
                        /** @enum {string} */
                        provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model: string;
                        daily_limit: number;
                        used_today: number;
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
    AiController_create: {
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
                    enrollment_id: string;
                    /** @enum {string} */
                    task_kind: "assignment_suggestion";
                    /** Format: uuid */
                    lesson_id?: string;
                    /** @enum {string} */
                    focus_skill?: "listening" | "speaking" | "reading" | "writing";
                    /** @enum {string} */
                    writing_task_type?: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                    rubric_version?: string;
                    teacher_guidance?: string;
                } | {
                    /** Format: uuid */
                    enrollment_id: string;
                    /** @enum {string} */
                    task_kind: "plan_adaptation_suggestion";
                    /** Format: uuid */
                    plan_id?: string;
                    rubric_version?: string;
                    teacher_guidance?: string;
                } | {
                    /** Format: uuid */
                    enrollment_id?: string;
                    /** @enum {string} */
                    task_kind: "writing_review";
                    /** Format: uuid */
                    assignment_id: string;
                    /** Format: uuid */
                    submission_id?: string;
                    rubric_version?: string;
                    /** @enum {string} */
                    writing_task_type?: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                    chart_context?: string;
                    teacher_guidance?: string;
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
                        requested_by: string;
                        /** @enum {string} */
                        task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                        context_hash: string;
                        /** @enum {string} */
                        status: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                        provider: string;
                        model: string;
                        input_payload: {
                            /** @enum {number} */
                            schema_version: 1;
                            /** @enum {string} */
                            task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                            /** Format: uuid */
                            enrollment_id: string;
                            scope_label: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            rubric_version: string;
                            rubric_meta: {
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            };
                            rubric_criteria: {
                                criterion_code: string;
                                title: string;
                                description: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                            }[];
                            student_target_description: string;
                            plan_snapshot: {
                                /** Format: uuid */
                                plan_id: string;
                                revision: number;
                                version: number;
                                goal: string;
                                items: {
                                    /** Format: uuid */
                                    item_id: string;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    /** @enum {string} */
                                    stage_status: "not_started" | "in_progress" | "completed";
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                            } | null;
                            goal_evidence_excerpts: {
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                source_excerpt: string;
                                comment: string;
                            }[];
                            assignment: {
                                /** Format: uuid */
                                id: string;
                                title: string;
                                instructions: string;
                                /** @enum {string|null} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                chart_context: string | null;
                            } | null;
                            submission: {
                                /** Format: uuid */
                                id: string;
                                version: number;
                                attempt_no: number;
                                answer_text: string;
                                answer_truncated: boolean;
                                original_char_count: number;
                                /** Format: uuid */
                                mentor_id: string;
                            } | null;
                            /** @enum {string|null} */
                            focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                            teacher_guidance: string | null;
                            knowledge_graph_snapshot?: {
                                skill_summary: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    /** @enum {string} */
                                    mastery_state: "mastered" | "in_progress" | "weak" | "unassessed";
                                    /** @enum {string} */
                                    score_bucket: "low" | "mid" | "high" | "unassessed";
                                    at_risk_cards: number;
                                }[];
                                weak_criteria: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    criterion_code: string;
                                    title: string;
                                }[];
                                recurring_errors: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    category: string;
                                    pattern: string;
                                    count: number;
                                }[];
                                at_risk_fsrs_topics: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    category: string;
                                    /** @enum {string} */
                                    risk_bucket: "due_now" | "at_risk";
                                    label: string;
                                }[];
                                mastered_highlights: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    label: string;
                                }[];
                            } | null;
                            source_snapshot: {
                                /** Format: uuid */
                                mentor_id: string;
                                /** Format: uuid */
                                plan_id: string | null;
                                plan_version: number | null;
                                /** @enum {string|null} */
                                plan_status: "draft" | "published" | "retired" | null;
                                /** Format: uuid */
                                submission_id: string | null;
                                submission_version: number | null;
                                submission_reviewed: boolean | null;
                                consent_version?: number;
                            };
                        };
                        output_payload: {
                            /** @enum {string} */
                            task_kind: "writing_review";
                            rubric_version: string;
                            /** @enum {string} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            band_score: number | null;
                            assignment_score_percent: number;
                            suggested_score: number;
                            scale_note: string;
                            criterion_scores: {
                                criterion_code: string;
                                title: string;
                                score: number;
                                rationale: string;
                                evidence_quote: string;
                            }[];
                            strengths: string[];
                            improvements: string[];
                            suggested_feedback: string;
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | {
                            /** @enum {string} */
                            task_kind: "assignment_suggestion";
                            title: string;
                            instructions: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string|null} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                            suggested_due_days: number;
                            linked_goal_item_ids: string[];
                            rationale: string;
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | {
                            /** @enum {string} */
                            task_kind: "plan_adaptation_suggestion";
                            /** Format: uuid */
                            base_plan_id: string;
                            goal: string;
                            summary_rationale: string;
                            items: {
                                /** Format: uuid */
                                source_item_id: string | null;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                target_score: number | null;
                                /** Format: date */
                                target_date: string | null;
                                goal_requirement: {
                                    min_evidence_count: number;
                                    /** @enum {string} */
                                    required_attainment: "with_support" | "independent";
                                } | null;
                                change_reason: string;
                            }[];
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | (null);
                        error_code: string | null;
                        error_message: string | null;
                        attempt_count: number;
                        /** Format: date-time */
                        started_at: string | null;
                        /** Format: date-time */
                        finished_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        decision: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            job_id: string;
                            /** Format: uuid */
                            decided_by: string;
                            /** @enum {string} */
                            decision: "accepted" | "accepted_with_edits" | "rejected";
                            target_entity_type: string | null;
                            /** Format: uuid */
                            target_entity_id: string | null;
                            applied_payload: {
                                title?: string;
                                instructions?: string;
                                /** Format: date-time */
                                due_at?: string;
                                /** Format: uuid */
                                lesson_id?: string | null;
                                linked_goal_item_ids?: string[];
                                goal?: string;
                                revision?: number;
                                items?: {
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement?: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                                score?: number;
                                feedback?: string;
                                band_score?: number | null;
                                rubric_version?: string;
                            } | null;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        student_display_name?: string;
                        course_title_snapshot?: string;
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
                        enrollment_id: string;
                        /** Format: uuid */
                        requested_by: string;
                        /** @enum {string} */
                        task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                        context_hash: string;
                        /** @enum {string} */
                        status: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                        provider: string;
                        model: string;
                        input_payload: {
                            /** @enum {number} */
                            schema_version: 1;
                            /** @enum {string} */
                            task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                            /** Format: uuid */
                            enrollment_id: string;
                            scope_label: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            rubric_version: string;
                            rubric_meta: {
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            };
                            rubric_criteria: {
                                criterion_code: string;
                                title: string;
                                description: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                            }[];
                            student_target_description: string;
                            plan_snapshot: {
                                /** Format: uuid */
                                plan_id: string;
                                revision: number;
                                version: number;
                                goal: string;
                                items: {
                                    /** Format: uuid */
                                    item_id: string;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    /** @enum {string} */
                                    stage_status: "not_started" | "in_progress" | "completed";
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                            } | null;
                            goal_evidence_excerpts: {
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                source_excerpt: string;
                                comment: string;
                            }[];
                            assignment: {
                                /** Format: uuid */
                                id: string;
                                title: string;
                                instructions: string;
                                /** @enum {string|null} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                chart_context: string | null;
                            } | null;
                            submission: {
                                /** Format: uuid */
                                id: string;
                                version: number;
                                attempt_no: number;
                                answer_text: string;
                                answer_truncated: boolean;
                                original_char_count: number;
                                /** Format: uuid */
                                mentor_id: string;
                            } | null;
                            /** @enum {string|null} */
                            focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                            teacher_guidance: string | null;
                            knowledge_graph_snapshot?: {
                                skill_summary: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    /** @enum {string} */
                                    mastery_state: "mastered" | "in_progress" | "weak" | "unassessed";
                                    /** @enum {string} */
                                    score_bucket: "low" | "mid" | "high" | "unassessed";
                                    at_risk_cards: number;
                                }[];
                                weak_criteria: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    criterion_code: string;
                                    title: string;
                                }[];
                                recurring_errors: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    category: string;
                                    pattern: string;
                                    count: number;
                                }[];
                                at_risk_fsrs_topics: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    category: string;
                                    /** @enum {string} */
                                    risk_bucket: "due_now" | "at_risk";
                                    label: string;
                                }[];
                                mastered_highlights: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    label: string;
                                }[];
                            } | null;
                            source_snapshot: {
                                /** Format: uuid */
                                mentor_id: string;
                                /** Format: uuid */
                                plan_id: string | null;
                                plan_version: number | null;
                                /** @enum {string|null} */
                                plan_status: "draft" | "published" | "retired" | null;
                                /** Format: uuid */
                                submission_id: string | null;
                                submission_version: number | null;
                                submission_reviewed: boolean | null;
                                consent_version?: number;
                            };
                        };
                        output_payload: {
                            /** @enum {string} */
                            task_kind: "writing_review";
                            rubric_version: string;
                            /** @enum {string} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            band_score: number | null;
                            assignment_score_percent: number;
                            suggested_score: number;
                            scale_note: string;
                            criterion_scores: {
                                criterion_code: string;
                                title: string;
                                score: number;
                                rationale: string;
                                evidence_quote: string;
                            }[];
                            strengths: string[];
                            improvements: string[];
                            suggested_feedback: string;
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | {
                            /** @enum {string} */
                            task_kind: "assignment_suggestion";
                            title: string;
                            instructions: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string|null} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                            suggested_due_days: number;
                            linked_goal_item_ids: string[];
                            rationale: string;
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | {
                            /** @enum {string} */
                            task_kind: "plan_adaptation_suggestion";
                            /** Format: uuid */
                            base_plan_id: string;
                            goal: string;
                            summary_rationale: string;
                            items: {
                                /** Format: uuid */
                                source_item_id: string | null;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                target_score: number | null;
                                /** Format: date */
                                target_date: string | null;
                                goal_requirement: {
                                    min_evidence_count: number;
                                    /** @enum {string} */
                                    required_attainment: "with_support" | "independent";
                                } | null;
                                change_reason: string;
                            }[];
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | (null);
                        error_code: string | null;
                        error_message: string | null;
                        attempt_count: number;
                        /** Format: date-time */
                        started_at: string | null;
                        /** Format: date-time */
                        finished_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        decision: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            job_id: string;
                            /** Format: uuid */
                            decided_by: string;
                            /** @enum {string} */
                            decision: "accepted" | "accepted_with_edits" | "rejected";
                            target_entity_type: string | null;
                            /** Format: uuid */
                            target_entity_id: string | null;
                            applied_payload: {
                                title?: string;
                                instructions?: string;
                                /** Format: date-time */
                                due_at?: string;
                                /** Format: uuid */
                                lesson_id?: string | null;
                                linked_goal_item_ids?: string[];
                                goal?: string;
                                revision?: number;
                                items?: {
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement?: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                                score?: number;
                                feedback?: string;
                                band_score?: number | null;
                                rubric_version?: string;
                            } | null;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        student_display_name?: string;
                        course_title_snapshot?: string;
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
    AiController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        requested_by: string;
                        /** @enum {string} */
                        task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                        context_hash: string;
                        /** @enum {string} */
                        status: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                        provider: string;
                        model: string;
                        input_payload: {
                            /** @enum {number} */
                            schema_version: 1;
                            /** @enum {string} */
                            task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                            /** Format: uuid */
                            enrollment_id: string;
                            scope_label: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            rubric_version: string;
                            rubric_meta: {
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            };
                            rubric_criteria: {
                                criterion_code: string;
                                title: string;
                                description: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                            }[];
                            student_target_description: string;
                            plan_snapshot: {
                                /** Format: uuid */
                                plan_id: string;
                                revision: number;
                                version: number;
                                goal: string;
                                items: {
                                    /** Format: uuid */
                                    item_id: string;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    /** @enum {string} */
                                    stage_status: "not_started" | "in_progress" | "completed";
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                            } | null;
                            goal_evidence_excerpts: {
                                /** Format: uuid */
                                item_id: string;
                                /** @enum {string} */
                                attainment: "needs_practice" | "with_support" | "independent";
                                /** @enum {string} */
                                source_kind: "lesson" | "submission" | "assessment";
                                source_excerpt: string;
                                comment: string;
                            }[];
                            assignment: {
                                /** Format: uuid */
                                id: string;
                                title: string;
                                instructions: string;
                                /** @enum {string|null} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                chart_context: string | null;
                            } | null;
                            submission: {
                                /** Format: uuid */
                                id: string;
                                version: number;
                                attempt_no: number;
                                answer_text: string;
                                answer_truncated: boolean;
                                original_char_count: number;
                                /** Format: uuid */
                                mentor_id: string;
                            } | null;
                            /** @enum {string|null} */
                            focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                            teacher_guidance: string | null;
                            knowledge_graph_snapshot?: {
                                skill_summary: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    /** @enum {string} */
                                    mastery_state: "mastered" | "in_progress" | "weak" | "unassessed";
                                    /** @enum {string} */
                                    score_bucket: "low" | "mid" | "high" | "unassessed";
                                    at_risk_cards: number;
                                }[];
                                weak_criteria: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    criterion_code: string;
                                    title: string;
                                }[];
                                recurring_errors: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    category: string;
                                    pattern: string;
                                    count: number;
                                }[];
                                at_risk_fsrs_topics: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    category: string;
                                    /** @enum {string} */
                                    risk_bucket: "due_now" | "at_risk";
                                    label: string;
                                }[];
                                mastered_highlights: {
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    label: string;
                                }[];
                            } | null;
                            source_snapshot: {
                                /** Format: uuid */
                                mentor_id: string;
                                /** Format: uuid */
                                plan_id: string | null;
                                plan_version: number | null;
                                /** @enum {string|null} */
                                plan_status: "draft" | "published" | "retired" | null;
                                /** Format: uuid */
                                submission_id: string | null;
                                submission_version: number | null;
                                submission_reviewed: boolean | null;
                                consent_version?: number;
                            };
                        };
                        output_payload: {
                            /** @enum {string} */
                            task_kind: "writing_review";
                            rubric_version: string;
                            /** @enum {string} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            band_score: number | null;
                            assignment_score_percent: number;
                            suggested_score: number;
                            scale_note: string;
                            criterion_scores: {
                                criterion_code: string;
                                title: string;
                                score: number;
                                rationale: string;
                                evidence_quote: string;
                            }[];
                            strengths: string[];
                            improvements: string[];
                            suggested_feedback: string;
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | {
                            /** @enum {string} */
                            task_kind: "assignment_suggestion";
                            title: string;
                            instructions: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string|null} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                            suggested_due_days: number;
                            linked_goal_item_ids: string[];
                            rationale: string;
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | {
                            /** @enum {string} */
                            task_kind: "plan_adaptation_suggestion";
                            /** Format: uuid */
                            base_plan_id: string;
                            goal: string;
                            summary_rationale: string;
                            items: {
                                /** Format: uuid */
                                source_item_id: string | null;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                target_score: number | null;
                                /** Format: date */
                                target_date: string | null;
                                goal_requirement: {
                                    min_evidence_count: number;
                                    /** @enum {string} */
                                    required_attainment: "with_support" | "independent";
                                } | null;
                                change_reason: string;
                            }[];
                            usage: {
                                input_tokens: number;
                                output_tokens: number;
                                latency_ms: number;
                            };
                        } | (null);
                        error_code: string | null;
                        error_message: string | null;
                        attempt_count: number;
                        /** Format: date-time */
                        started_at: string | null;
                        /** Format: date-time */
                        finished_at: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        decision: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            job_id: string;
                            /** Format: uuid */
                            decided_by: string;
                            /** @enum {string} */
                            decision: "accepted" | "accepted_with_edits" | "rejected";
                            target_entity_type: string | null;
                            /** Format: uuid */
                            target_entity_id: string | null;
                            applied_payload: {
                                title?: string;
                                instructions?: string;
                                /** Format: date-time */
                                due_at?: string;
                                /** Format: uuid */
                                lesson_id?: string | null;
                                linked_goal_item_ids?: string[];
                                goal?: string;
                                revision?: number;
                                items?: {
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement?: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                                score?: number;
                                feedback?: string;
                                band_score?: number | null;
                                rubric_version?: string;
                            } | null;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        student_display_name?: string;
                        course_title_snapshot?: string;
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
    AiController_decide: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    decision: "accepted" | "accepted_with_edits" | "rejected";
                    /** @default  */
                    reason?: string;
                    /** Format: date-time */
                    due_at?: string;
                    assignment_edits?: {
                        title: string;
                        instructions: string;
                        /** Format: date-time */
                        due_at: string;
                        /** Format: uuid */
                        lesson_id?: string | null;
                        /** @default [] */
                        linked_goal_item_ids?: string[];
                    };
                    plan_edits?: {
                        goal: string;
                        items: {
                            /**
                             * Format: uuid
                             * @default null
                             */
                            source_item_id?: string | null;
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
                            goal_requirement?: {
                                min_evidence_count: number;
                                /** @enum {string} */
                                required_attainment: "with_support" | "independent";
                            } | null;
                        }[];
                    };
                    writing_review_edits?: {
                        score: number;
                        feedback: string;
                    };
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
                        job: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            requested_by: string;
                            /** @enum {string} */
                            task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                            context_hash: string;
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed" | "stale" | "cancelled";
                            provider: string;
                            model: string;
                            input_payload: {
                                /** @enum {number} */
                                schema_version: 1;
                                /** @enum {string} */
                                task_kind: "assignment_suggestion" | "plan_adaptation_suggestion" | "writing_review";
                                /** Format: uuid */
                                enrollment_id: string;
                                scope_label: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                rubric_version: string;
                                rubric_meta: {
                                    title: string;
                                    scale_min: number;
                                    scale_max: number;
                                    step: number;
                                    unit_label: string;
                                    /** @enum {string} */
                                    aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                };
                                rubric_criteria: {
                                    criterion_code: string;
                                    title: string;
                                    description: string;
                                    scale_min: number;
                                    scale_max: number;
                                    step: number;
                                }[];
                                student_target_description: string;
                                plan_snapshot: {
                                    /** Format: uuid */
                                    plan_id: string;
                                    revision: number;
                                    version: number;
                                    goal: string;
                                    items: {
                                        /** Format: uuid */
                                        item_id: string;
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        objective: string;
                                        target_score: number | null;
                                        /** Format: date */
                                        target_date: string | null;
                                        /** @enum {string} */
                                        stage_status: "not_started" | "in_progress" | "completed";
                                        goal_requirement: {
                                            min_evidence_count: number;
                                            /** @enum {string} */
                                            required_attainment: "with_support" | "independent";
                                        } | null;
                                    }[];
                                } | null;
                                goal_evidence_excerpts: {
                                    /** Format: uuid */
                                    item_id: string;
                                    /** @enum {string} */
                                    attainment: "needs_practice" | "with_support" | "independent";
                                    /** @enum {string} */
                                    source_kind: "lesson" | "submission" | "assessment";
                                    source_excerpt: string;
                                    comment: string;
                                }[];
                                assignment: {
                                    /** Format: uuid */
                                    id: string;
                                    title: string;
                                    instructions: string;
                                    /** @enum {string|null} */
                                    writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                    chart_context: string | null;
                                } | null;
                                submission: {
                                    /** Format: uuid */
                                    id: string;
                                    version: number;
                                    attempt_no: number;
                                    answer_text: string;
                                    answer_truncated: boolean;
                                    original_char_count: number;
                                    /** Format: uuid */
                                    mentor_id: string;
                                } | null;
                                /** @enum {string|null} */
                                focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                                teacher_guidance: string | null;
                                knowledge_graph_snapshot?: {
                                    skill_summary: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        /** @enum {string} */
                                        mastery_state: "mastered" | "in_progress" | "weak" | "unassessed";
                                        /** @enum {string} */
                                        score_bucket: "low" | "mid" | "high" | "unassessed";
                                        at_risk_cards: number;
                                    }[];
                                    weak_criteria: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        criterion_code: string;
                                        title: string;
                                    }[];
                                    recurring_errors: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        category: string;
                                        pattern: string;
                                        count: number;
                                    }[];
                                    at_risk_fsrs_topics: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        category: string;
                                        /** @enum {string} */
                                        risk_bucket: "due_now" | "at_risk";
                                        label: string;
                                    }[];
                                    mastered_highlights: {
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        label: string;
                                    }[];
                                } | null;
                                source_snapshot: {
                                    /** Format: uuid */
                                    mentor_id: string;
                                    /** Format: uuid */
                                    plan_id: string | null;
                                    plan_version: number | null;
                                    /** @enum {string|null} */
                                    plan_status: "draft" | "published" | "retired" | null;
                                    /** Format: uuid */
                                    submission_id: string | null;
                                    submission_version: number | null;
                                    submission_reviewed: boolean | null;
                                    consent_version?: number;
                                };
                            };
                            output_payload: {
                                /** @enum {string} */
                                task_kind: "writing_review";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                band_score: number | null;
                                assignment_score_percent: number;
                                suggested_score: number;
                                scale_note: string;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                improvements: string[];
                                suggested_feedback: string;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                task_kind: "assignment_suggestion";
                                title: string;
                                instructions: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                /** @enum {string|null} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                                suggested_due_days: number;
                                linked_goal_item_ids: string[];
                                rationale: string;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                task_kind: "plan_adaptation_suggestion";
                                /** Format: uuid */
                                base_plan_id: string;
                                goal: string;
                                summary_rationale: string;
                                items: {
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                    change_reason: string;
                                }[];
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            error_code: string | null;
                            error_message: string | null;
                            attempt_count: number;
                            /** Format: date-time */
                            started_at: string | null;
                            /** Format: date-time */
                            finished_at: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                            decision: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                job_id: string;
                                /** Format: uuid */
                                decided_by: string;
                                /** @enum {string} */
                                decision: "accepted" | "accepted_with_edits" | "rejected";
                                target_entity_type: string | null;
                                /** Format: uuid */
                                target_entity_id: string | null;
                                applied_payload: {
                                    title?: string;
                                    instructions?: string;
                                    /** Format: date-time */
                                    due_at?: string;
                                    /** Format: uuid */
                                    lesson_id?: string | null;
                                    linked_goal_item_ids?: string[];
                                    goal?: string;
                                    revision?: number;
                                    items?: {
                                        /** Format: uuid */
                                        source_item_id: string | null;
                                        /** @enum {string} */
                                        skill: "listening" | "speaking" | "reading" | "writing";
                                        objective: string;
                                        target_score: number | null;
                                        /** Format: date */
                                        target_date: string | null;
                                        goal_requirement?: {
                                            min_evidence_count: number;
                                            /** @enum {string} */
                                            required_attainment: "with_support" | "independent";
                                        } | null;
                                    }[];
                                    score?: number;
                                    feedback?: string;
                                    band_score?: number | null;
                                    rubric_version?: string;
                                } | null;
                                reason: string;
                                /** Format: date-time */
                                created_at: string;
                            } | null;
                            student_display_name?: string;
                            course_title_snapshot?: string;
                        };
                        decision: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            job_id: string;
                            /** Format: uuid */
                            decided_by: string;
                            /** @enum {string} */
                            decision: "accepted" | "accepted_with_edits" | "rejected";
                            target_entity_type: string | null;
                            /** Format: uuid */
                            target_entity_id: string | null;
                            applied_payload: {
                                title?: string;
                                instructions?: string;
                                /** Format: date-time */
                                due_at?: string;
                                /** Format: uuid */
                                lesson_id?: string | null;
                                linked_goal_item_ids?: string[];
                                goal?: string;
                                revision?: number;
                                items?: {
                                    /** Format: uuid */
                                    source_item_id: string | null;
                                    /** @enum {string} */
                                    skill: "listening" | "speaking" | "reading" | "writing";
                                    objective: string;
                                    target_score: number | null;
                                    /** Format: date */
                                    target_date: string | null;
                                    goal_requirement?: {
                                        min_evidence_count: number;
                                        /** @enum {string} */
                                        required_attainment: "with_support" | "independent";
                                    } | null;
                                }[];
                                score?: number;
                                feedback?: string;
                                band_score?: number | null;
                                rubric_version?: string;
                            } | null;
                            reason: string;
                            /** Format: date-time */
                            created_at: string;
                        };
                        target_entity_type: string | null;
                        /** Format: uuid */
                        target_entity_id: string | null;
                        created_assignment: {
                            /** @enum {string} */
                            submission_state: "not_submitted" | "submitted" | "reviewed" | "revision_requested" | "revision_expired";
                            /** Format: date-time */
                            action_due_at: string;
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            lesson_id: string | null;
                            /** Format: uuid */
                            teacher_id: string;
                            /** @enum {string|null} */
                            focus_skill: "listening" | "speaking" | "reading" | "writing" | null;
                            title: string;
                            instructions: string;
                            /** Format: date-time */
                            due_at: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                        } | null;
                        created_plan: {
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
                                /** Format: uuid */
                                source_item_id: string | null;
                                target_score: number | null;
                                /** Format: date */
                                target_date: string | null;
                                goal_requirement?: {
                                    min_evidence_count: number;
                                    /** @enum {string} */
                                    required_attainment: "with_support" | "independent";
                                } | null;
                            }[];
                        } | null;
                        reviewed_submission: {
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
                            attempt_no: number;
                            /** Format: uuid */
                            revision_request_id: string | null;
                            revision_instructions: string | null;
                            /** Format: date-time */
                            revision_due_at: string | null;
                            /** Format: uuid */
                            reviewer_id: string | null;
                            /** Format: date-time */
                            reviewed_at: string | null;
                            score: number | null;
                            feedback: string | null;
                            version: number;
                        } | null;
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
    AiConsentController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        allowed: boolean;
                        explicitly_set: boolean;
                        can_update?: boolean;
                        version: number;
                        /** @enum {string} */
                        default_policy: "allowed" | "required";
                        ai_enabled: boolean;
                        /** Format: date-time */
                        updated_at: string | null;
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
    AiConsentController_update: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    allowed: boolean;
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
                        enrollment_id: string;
                        allowed: boolean;
                        explicitly_set: boolean;
                        can_update?: boolean;
                        version: number;
                        /** @enum {string} */
                        default_policy: "allowed" | "required";
                        ai_enabled: boolean;
                        /** Format: date-time */
                        updated_at: string | null;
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
    AiPracticeController_recommendations: {
        parameters: {
            query: {
                enrollment_id: string;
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
                        ai_enabled: boolean;
                        ai_consent_allowed: boolean;
                        ai_consent_version: number;
                        /** @enum {string} */
                        execution_mode: "fixture" | "live" | "disabled";
                        /** @enum {string} */
                        audio_mode: "browser_only" | "provider_audio";
                        supported_audio_mimes: ("audio/wav" | "audio/webm" | "audio/ogg" | "audio/mpeg" | "audio/mp4")[];
                        /** @enum {string} */
                        onboarding_status: "not_applicable" | "awaiting_diagnostic" | "awaiting_plan" | "ready";
                        /** @enum {string} */
                        practice_access: "diagnostic_warmup" | "full" | "closed";
                        resolved_rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        weakest_skills: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            normalized_score: number | null;
                            latest_score: number | null;
                            scale_max: number | null;
                            unit_label: string | null;
                            rationale: string;
                        }[];
                        due_review_count: number;
                        daily_limit: number;
                        daily_used: number;
                        recommendations: {
                            recommendation_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            topic_title: string;
                            rationale: string;
                            /** Format: uuid */
                            focus_goal_id: string | null;
                            /** Format: uuid */
                            source_lesson_error_id: string | null;
                            /** Format: uuid */
                            source_takeaway_id: string | null;
                            /** @enum {string|null} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2" | null;
                            /** @enum {string|null} */
                            speaking_part_kind?: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario" | null;
                            runnable: boolean;
                            /** @enum {string} */
                            availability_status: "ready" | "ai_disabled" | "consent_required" | "enrollment_closed";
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
    AiPracticeController_studySummary: {
        parameters: {
            query: {
                enrollment_id: string;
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
                        as_of_date: string;
                        /** @enum {string} */
                        timezone: "Asia/Ho_Chi_Minh";
                        streak: {
                            current_streak_days: number;
                            longest_streak_days: number;
                            studied_today: boolean;
                            last_activity_date: string | null;
                        };
                        weekly_goal: {
                            week_start_date: string;
                            week_end_date: string;
                            target_days: number;
                            active_days: number;
                            remaining_days: number;
                            goal_met: boolean;
                            days: {
                                date: string;
                                is_today: boolean;
                                is_future: boolean;
                                active: boolean;
                                activity_count: number;
                            }[];
                        };
                        roadmap: {
                            /** @enum {string} */
                            phase: "awaiting_diagnostic" | "awaiting_plan" | "active_plan" | "reassessment_due" | "plan_completed" | "paused" | "closed";
                            /** Format: uuid */
                            plan_id: string | null;
                            plan_revision: number | null;
                            plan_goal: string | null;
                            completion_percent: number;
                            completed_goals: number;
                            total_goals: number;
                            overdue_goals: number;
                            focus_goal: {
                                /** Format: uuid */
                                id: string;
                                sequence_no: number;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                objective: string;
                                /** @enum {string} */
                                status: "not_started" | "in_progress" | "completed";
                                overdue: boolean;
                                target_date: string | null;
                            } | null;
                            reassessment_due: boolean;
                        };
                        daily_plan: {
                            estimated_total_minutes: number;
                            completed_steps: number;
                            total_steps: number;
                            steps: {
                                step_id: string;
                                /** @enum {string} */
                                kind: "diagnostic_onboarding" | "reassessment_checkpoint" | "homework_due" | "lesson_prep" | "review_cards" | "ai_practice";
                                title: string;
                                detail: string;
                                estimated_minutes: number;
                                /** @enum {string} */
                                status: "pending" | "completed";
                                action_href: string;
                                blocked_reason: string | null;
                            }[];
                        };
                        vocab_deck: {
                            due_count: number;
                            active_count: number;
                            mastered_count: number;
                            learner_saved_count: number;
                            reviewed_today_count: number;
                        };
                        skill_progress: {
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            baseline_score: number | null;
                            baseline_normalized: number | null;
                            latest_practice_score: number | null;
                            previous_practice_score: number | null;
                            delta: number | null;
                            scale_max: number | null;
                            unit_label: string | null;
                            completed_attempts_count: number;
                            points: {
                                date: string;
                                score: number;
                                normalized_score: number;
                                rubric_version: string;
                                unit_label: string;
                            }[];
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
    AiPracticeController_askCoach: {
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
                    question: string;
                    /**
                     * @default other
                     * @enum {string}
                     */
                    route_context?: "dashboard" | "schedule" | "roadmap" | "assignments" | "competency" | "review" | "practice" | "other";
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
                        id: string;
                        question: string;
                        thought_summary: string;
                        answer: string;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        action_card: {
                            title: string;
                            badge: string;
                            detail: string;
                            primary_label: string;
                            primary_to: string;
                            secondary_label: string | null;
                            secondary_to: string | null;
                        } | null;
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
    AiPracticeController_listSessions: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                enrollment_id?: string;
                skill?: "listening" | "speaking" | "reading" | "writing";
                status?: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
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
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                            rubric_version: string;
                            resolved_rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            rubric_criteria: {
                                /** Format: uuid */
                                id: string;
                                rubric_version: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                task_code: string;
                                criterion_code: string;
                                title: string;
                                description: string;
                                display_order: number;
                                weight: number;
                            }[];
                            topic_title: string;
                            /** Format: uuid */
                            focus_goal_id: string | null;
                            /** Format: uuid */
                            source_lesson_error_id: string | null;
                            /** Format: uuid */
                            source_takeaway_id: string | null;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            prompt_payload: {
                                /** @enum {string} */
                                skill: "listening";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                instructions: string;
                                scenario_title: string;
                                context_preview: string;
                                segments: {
                                    speaker_label: string;
                                    text: string;
                                }[];
                                segment_count?: number;
                                speaker_labels?: string[];
                                audio_script?: string;
                                questions: {
                                    question_id: string;
                                    prompt: string;
                                    options: {
                                        /** @enum {string} */
                                        key: "A" | "B" | "C" | "D";
                                        text: string;
                                    }[];
                                    /** @enum {string} */
                                    correct_option?: "A" | "B" | "C" | "D";
                                    explanation?: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                skill: "speaking";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                prompt_title: string;
                                prompt_text: string;
                                cue_points: string[];
                                follow_up_questions: string[];
                                prep_seconds: number;
                                speaking_seconds: number;
                                model_outline: string[];
                            } | {
                                /** @enum {string} */
                                skill: "reading";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                instructions: string;
                                passage_title: string;
                                passage_text: string;
                                questions: {
                                    question_id: string;
                                    prompt: string;
                                    options: {
                                        /** @enum {string} */
                                        key: "A" | "B" | "C" | "D";
                                        text: string;
                                    }[];
                                    /** @enum {string} */
                                    correct_option?: "A" | "B" | "C" | "D";
                                    explanation?: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                skill: "writing";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                prompt_title: string;
                                prompt_text: string;
                                chart_notes: string | null;
                                checklist_hints: string[];
                                target_word_range: {
                                    min: number;
                                    max: number;
                                };
                            } | (null);
                            /** @enum {string} */
                            status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                            /** @enum {string} */
                            provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            model_name: string;
                            prompt_version: string;
                            source_context_hash: string;
                            error_code: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            expires_at: string | null;
                            attempts: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                session_id: string;
                                attempt_number: number;
                                submission_payload: {
                                    answers: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                    }[];
                                } | {
                                    essay_text: string;
                                    original_char_count: number;
                                    truncated: boolean;
                                } | {
                                    transcript_text: string | null;
                                    /** @enum {string} */
                                    input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                    duration_seconds: number | null;
                                    audio_mime_type?: string | null;
                                    audio_byte_length?: number | null;
                                    original_char_count: number;
                                    truncated: boolean;
                                };
                                transcript_text: string | null;
                                ai_feedback_payload: {
                                    /** @enum {string} */
                                    kind: "listening_feedback";
                                    correct_count: number;
                                    total_questions: number;
                                    score_percent: number;
                                    rubric_score: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    audio_script: string | null;
                                    question_results: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                        is_correct: boolean;
                                        explanation: string;
                                        /** @enum {string|null} */
                                        correct_option: "A" | "B" | "C" | "D" | null;
                                    }[];
                                    summary: string;
                                    delta_from_previous: number | null;
                                } | {
                                    /** @enum {string} */
                                    kind: "speaking_feedback";
                                    rubric_version: string;
                                    /** @enum {string} */
                                    part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                    /** @enum {string} */
                                    grading_mode: "ai_partial_rubric" | "ai_rubric";
                                    /** @enum {string} */
                                    input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                    pronunciation_evaluated: boolean;
                                    pronunciation_disclaimer: string | null;
                                    transcribed_text?: string | null;
                                    criteria_evaluated: string[];
                                    criteria_omitted: string[];
                                    overall_score: number;
                                    score_percent: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    criterion_scores: {
                                        criterion_code: string;
                                        title: string;
                                        score: number;
                                        rationale: string;
                                        evidence_quote: string;
                                    }[];
                                    strengths: string[];
                                    errors: {
                                        /** @enum {string} */
                                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                        quote: string;
                                        correction: string;
                                        explanation: string;
                                    }[];
                                    next_steps: string[];
                                    overall_comment: string;
                                    previous_score: number | null;
                                    delta_from_previous: number | null;
                                    usage: {
                                        input_tokens: number;
                                        output_tokens: number;
                                        latency_ms: number;
                                    };
                                } | {
                                    /** @enum {string} */
                                    kind: "reading_feedback";
                                    correct_count: number;
                                    total_questions: number;
                                    score_percent: number;
                                    rubric_score: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    question_results: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                        is_correct: boolean;
                                        explanation: string;
                                        /** @enum {string|null} */
                                        correct_option: "A" | "B" | "C" | "D" | null;
                                    }[];
                                    summary: string;
                                    delta_from_previous: number | null;
                                } | {
                                    /** @enum {string} */
                                    kind: "writing_feedback";
                                    rubric_version: string;
                                    /** @enum {string} */
                                    writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                    overall_score: number;
                                    score_percent: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    criterion_scores: {
                                        criterion_code: string;
                                        title: string;
                                        score: number;
                                        rationale: string;
                                        evidence_quote: string;
                                    }[];
                                    strengths: string[];
                                    errors: {
                                        /** @enum {string} */
                                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                        quote: string;
                                        correction: string;
                                        explanation: string;
                                    }[];
                                    next_steps: string[];
                                    overall_comment: string;
                                    previous_score: number | null;
                                    delta_from_previous: number | null;
                                    usage: {
                                        input_tokens: number;
                                        output_tokens: number;
                                        latency_ms: number;
                                    };
                                } | (null);
                                rubric_version: string | null;
                                criteria_evaluated: string[] | null;
                                criteria_omitted: string[] | null;
                                overall_band_estimate: number | null;
                                /** @enum {string} */
                                grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                                /** @enum {string} */
                                status: "queued" | "running" | "succeeded" | "failed";
                                provider_name: string | null;
                                model_name: string | null;
                                error_code: string | null;
                                /** Format: date-time */
                                created_at: string;
                                /** Format: date-time */
                                completed_at: string | null;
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
    AiPracticeController_createSession: {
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
                    enrollment_id: string;
                    /** @enum {string} */
                    skill: "listening" | "speaking" | "reading" | "writing";
                    /** @enum {string} */
                    mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                    /** @enum {string} */
                    difficulty_band?: "foundation" | "core" | "stretch";
                    /** @enum {string} */
                    writing_task_type?: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                    /** @enum {string} */
                    speaking_part_kind?: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                    /** Format: uuid */
                    focus_goal_id?: string;
                    /** Format: uuid */
                    source_lesson_error_id?: string;
                    /** Format: uuid */
                    source_takeaway_id?: string;
                    topic_hint?: string;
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
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        /** @enum {string} */
                        mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                        rubric_version: string;
                        resolved_rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        rubric_criteria: {
                            /** Format: uuid */
                            id: string;
                            rubric_version: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            description: string;
                            display_order: number;
                            weight: number;
                        }[];
                        topic_title: string;
                        /** Format: uuid */
                        focus_goal_id: string | null;
                        /** Format: uuid */
                        source_lesson_error_id: string | null;
                        /** Format: uuid */
                        source_takeaway_id: string | null;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        prompt_payload: {
                            /** @enum {string} */
                            skill: "listening";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            instructions: string;
                            scenario_title: string;
                            context_preview: string;
                            segments: {
                                speaker_label: string;
                                text: string;
                            }[];
                            segment_count?: number;
                            speaker_labels?: string[];
                            audio_script?: string;
                            questions: {
                                question_id: string;
                                prompt: string;
                                options: {
                                    /** @enum {string} */
                                    key: "A" | "B" | "C" | "D";
                                    text: string;
                                }[];
                                /** @enum {string} */
                                correct_option?: "A" | "B" | "C" | "D";
                                explanation?: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            skill: "speaking";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            /** @enum {string} */
                            part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                            prompt_title: string;
                            prompt_text: string;
                            cue_points: string[];
                            follow_up_questions: string[];
                            prep_seconds: number;
                            speaking_seconds: number;
                            model_outline: string[];
                        } | {
                            /** @enum {string} */
                            skill: "reading";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            instructions: string;
                            passage_title: string;
                            passage_text: string;
                            questions: {
                                question_id: string;
                                prompt: string;
                                options: {
                                    /** @enum {string} */
                                    key: "A" | "B" | "C" | "D";
                                    text: string;
                                }[];
                                /** @enum {string} */
                                correct_option?: "A" | "B" | "C" | "D";
                                explanation?: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            skill: "writing";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            /** @enum {string} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                            prompt_title: string;
                            prompt_text: string;
                            chart_notes: string | null;
                            checklist_hints: string[];
                            target_word_range: {
                                min: number;
                                max: number;
                            };
                        } | (null);
                        /** @enum {string} */
                        status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        prompt_version: string;
                        source_context_hash: string;
                        error_code: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        expires_at: string | null;
                        attempts: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            session_id: string;
                            attempt_number: number;
                            submission_payload: {
                                answers: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                }[];
                            } | {
                                essay_text: string;
                                original_char_count: number;
                                truncated: boolean;
                            } | {
                                transcript_text: string | null;
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                duration_seconds: number | null;
                                audio_mime_type?: string | null;
                                audio_byte_length?: number | null;
                                original_char_count: number;
                                truncated: boolean;
                            };
                            transcript_text: string | null;
                            ai_feedback_payload: {
                                /** @enum {string} */
                                kind: "listening_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                audio_script: string | null;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "speaking_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                /** @enum {string} */
                                grading_mode: "ai_partial_rubric" | "ai_rubric";
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                pronunciation_evaluated: boolean;
                                pronunciation_disclaimer: string | null;
                                transcribed_text?: string | null;
                                criteria_evaluated: string[];
                                criteria_omitted: string[];
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                kind: "reading_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "writing_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            rubric_version: string | null;
                            criteria_evaluated: string[] | null;
                            criteria_omitted: string[] | null;
                            overall_band_estimate: number | null;
                            /** @enum {string} */
                            grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed";
                            provider_name: string | null;
                            model_name: string | null;
                            error_code: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            completed_at: string | null;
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
    AiPracticeController_getSession: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        /** @enum {string} */
                        mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                        rubric_version: string;
                        resolved_rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        rubric_criteria: {
                            /** Format: uuid */
                            id: string;
                            rubric_version: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            description: string;
                            display_order: number;
                            weight: number;
                        }[];
                        topic_title: string;
                        /** Format: uuid */
                        focus_goal_id: string | null;
                        /** Format: uuid */
                        source_lesson_error_id: string | null;
                        /** Format: uuid */
                        source_takeaway_id: string | null;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        prompt_payload: {
                            /** @enum {string} */
                            skill: "listening";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            instructions: string;
                            scenario_title: string;
                            context_preview: string;
                            segments: {
                                speaker_label: string;
                                text: string;
                            }[];
                            segment_count?: number;
                            speaker_labels?: string[];
                            audio_script?: string;
                            questions: {
                                question_id: string;
                                prompt: string;
                                options: {
                                    /** @enum {string} */
                                    key: "A" | "B" | "C" | "D";
                                    text: string;
                                }[];
                                /** @enum {string} */
                                correct_option?: "A" | "B" | "C" | "D";
                                explanation?: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            skill: "speaking";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            /** @enum {string} */
                            part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                            prompt_title: string;
                            prompt_text: string;
                            cue_points: string[];
                            follow_up_questions: string[];
                            prep_seconds: number;
                            speaking_seconds: number;
                            model_outline: string[];
                        } | {
                            /** @enum {string} */
                            skill: "reading";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            instructions: string;
                            passage_title: string;
                            passage_text: string;
                            questions: {
                                question_id: string;
                                prompt: string;
                                options: {
                                    /** @enum {string} */
                                    key: "A" | "B" | "C" | "D";
                                    text: string;
                                }[];
                                /** @enum {string} */
                                correct_option?: "A" | "B" | "C" | "D";
                                explanation?: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            skill: "writing";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            /** @enum {string} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                            prompt_title: string;
                            prompt_text: string;
                            chart_notes: string | null;
                            checklist_hints: string[];
                            target_word_range: {
                                min: number;
                                max: number;
                            };
                        } | (null);
                        /** @enum {string} */
                        status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        prompt_version: string;
                        source_context_hash: string;
                        error_code: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        expires_at: string | null;
                        attempts: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            session_id: string;
                            attempt_number: number;
                            submission_payload: {
                                answers: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                }[];
                            } | {
                                essay_text: string;
                                original_char_count: number;
                                truncated: boolean;
                            } | {
                                transcript_text: string | null;
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                duration_seconds: number | null;
                                audio_mime_type?: string | null;
                                audio_byte_length?: number | null;
                                original_char_count: number;
                                truncated: boolean;
                            };
                            transcript_text: string | null;
                            ai_feedback_payload: {
                                /** @enum {string} */
                                kind: "listening_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                audio_script: string | null;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "speaking_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                /** @enum {string} */
                                grading_mode: "ai_partial_rubric" | "ai_rubric";
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                pronunciation_evaluated: boolean;
                                pronunciation_disclaimer: string | null;
                                transcribed_text?: string | null;
                                criteria_evaluated: string[];
                                criteria_omitted: string[];
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                kind: "reading_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "writing_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            rubric_version: string | null;
                            criteria_evaluated: string[] | null;
                            criteria_omitted: string[] | null;
                            overall_band_estimate: number | null;
                            /** @enum {string} */
                            grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed";
                            provider_name: string | null;
                            model_name: string | null;
                            error_code: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            completed_at: string | null;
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
    AiPracticeController_getSessionAudio: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        session_id: string;
                        /** @enum {string} */
                        mime_type: "audio/wav";
                        audio_base64: string;
                        byte_length: number;
                        duration_seconds: number;
                        segments_count: number;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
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
    AiPracticeController_submitAttempt: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    answers?: {
                        question_id: string;
                        /** @enum {string} */
                        selected_option: "A" | "B" | "C" | "D";
                    }[];
                    essay_text?: string;
                    transcript_text?: string;
                    /** @enum {string} */
                    input_modality?: "speech_recognition" | "typed_fallback";
                    duration_seconds?: number;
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
                        session: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                            rubric_version: string;
                            resolved_rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            rubric_criteria: {
                                /** Format: uuid */
                                id: string;
                                rubric_version: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                task_code: string;
                                criterion_code: string;
                                title: string;
                                description: string;
                                display_order: number;
                                weight: number;
                            }[];
                            topic_title: string;
                            /** Format: uuid */
                            focus_goal_id: string | null;
                            /** Format: uuid */
                            source_lesson_error_id: string | null;
                            /** Format: uuid */
                            source_takeaway_id: string | null;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            prompt_payload: {
                                /** @enum {string} */
                                skill: "listening";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                instructions: string;
                                scenario_title: string;
                                context_preview: string;
                                segments: {
                                    speaker_label: string;
                                    text: string;
                                }[];
                                segment_count?: number;
                                speaker_labels?: string[];
                                audio_script?: string;
                                questions: {
                                    question_id: string;
                                    prompt: string;
                                    options: {
                                        /** @enum {string} */
                                        key: "A" | "B" | "C" | "D";
                                        text: string;
                                    }[];
                                    /** @enum {string} */
                                    correct_option?: "A" | "B" | "C" | "D";
                                    explanation?: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                skill: "speaking";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                prompt_title: string;
                                prompt_text: string;
                                cue_points: string[];
                                follow_up_questions: string[];
                                prep_seconds: number;
                                speaking_seconds: number;
                                model_outline: string[];
                            } | {
                                /** @enum {string} */
                                skill: "reading";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                instructions: string;
                                passage_title: string;
                                passage_text: string;
                                questions: {
                                    question_id: string;
                                    prompt: string;
                                    options: {
                                        /** @enum {string} */
                                        key: "A" | "B" | "C" | "D";
                                        text: string;
                                    }[];
                                    /** @enum {string} */
                                    correct_option?: "A" | "B" | "C" | "D";
                                    explanation?: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                skill: "writing";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                prompt_title: string;
                                prompt_text: string;
                                chart_notes: string | null;
                                checklist_hints: string[];
                                target_word_range: {
                                    min: number;
                                    max: number;
                                };
                            } | (null);
                            /** @enum {string} */
                            status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                            /** @enum {string} */
                            provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            model_name: string;
                            prompt_version: string;
                            source_context_hash: string;
                            error_code: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            expires_at: string | null;
                            attempts: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                session_id: string;
                                attempt_number: number;
                                submission_payload: {
                                    answers: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                    }[];
                                } | {
                                    essay_text: string;
                                    original_char_count: number;
                                    truncated: boolean;
                                } | {
                                    transcript_text: string | null;
                                    /** @enum {string} */
                                    input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                    duration_seconds: number | null;
                                    audio_mime_type?: string | null;
                                    audio_byte_length?: number | null;
                                    original_char_count: number;
                                    truncated: boolean;
                                };
                                transcript_text: string | null;
                                ai_feedback_payload: {
                                    /** @enum {string} */
                                    kind: "listening_feedback";
                                    correct_count: number;
                                    total_questions: number;
                                    score_percent: number;
                                    rubric_score: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    audio_script: string | null;
                                    question_results: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                        is_correct: boolean;
                                        explanation: string;
                                        /** @enum {string|null} */
                                        correct_option: "A" | "B" | "C" | "D" | null;
                                    }[];
                                    summary: string;
                                    delta_from_previous: number | null;
                                } | {
                                    /** @enum {string} */
                                    kind: "speaking_feedback";
                                    rubric_version: string;
                                    /** @enum {string} */
                                    part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                    /** @enum {string} */
                                    grading_mode: "ai_partial_rubric" | "ai_rubric";
                                    /** @enum {string} */
                                    input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                    pronunciation_evaluated: boolean;
                                    pronunciation_disclaimer: string | null;
                                    transcribed_text?: string | null;
                                    criteria_evaluated: string[];
                                    criteria_omitted: string[];
                                    overall_score: number;
                                    score_percent: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    criterion_scores: {
                                        criterion_code: string;
                                        title: string;
                                        score: number;
                                        rationale: string;
                                        evidence_quote: string;
                                    }[];
                                    strengths: string[];
                                    errors: {
                                        /** @enum {string} */
                                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                        quote: string;
                                        correction: string;
                                        explanation: string;
                                    }[];
                                    next_steps: string[];
                                    overall_comment: string;
                                    previous_score: number | null;
                                    delta_from_previous: number | null;
                                    usage: {
                                        input_tokens: number;
                                        output_tokens: number;
                                        latency_ms: number;
                                    };
                                } | {
                                    /** @enum {string} */
                                    kind: "reading_feedback";
                                    correct_count: number;
                                    total_questions: number;
                                    score_percent: number;
                                    rubric_score: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    question_results: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                        is_correct: boolean;
                                        explanation: string;
                                        /** @enum {string|null} */
                                        correct_option: "A" | "B" | "C" | "D" | null;
                                    }[];
                                    summary: string;
                                    delta_from_previous: number | null;
                                } | {
                                    /** @enum {string} */
                                    kind: "writing_feedback";
                                    rubric_version: string;
                                    /** @enum {string} */
                                    writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                    overall_score: number;
                                    score_percent: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    criterion_scores: {
                                        criterion_code: string;
                                        title: string;
                                        score: number;
                                        rationale: string;
                                        evidence_quote: string;
                                    }[];
                                    strengths: string[];
                                    errors: {
                                        /** @enum {string} */
                                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                        quote: string;
                                        correction: string;
                                        explanation: string;
                                    }[];
                                    next_steps: string[];
                                    overall_comment: string;
                                    previous_score: number | null;
                                    delta_from_previous: number | null;
                                    usage: {
                                        input_tokens: number;
                                        output_tokens: number;
                                        latency_ms: number;
                                    };
                                } | (null);
                                rubric_version: string | null;
                                criteria_evaluated: string[] | null;
                                criteria_omitted: string[] | null;
                                overall_band_estimate: number | null;
                                /** @enum {string} */
                                grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                                /** @enum {string} */
                                status: "queued" | "running" | "succeeded" | "failed";
                                provider_name: string | null;
                                model_name: string | null;
                                error_code: string | null;
                                /** Format: date-time */
                                created_at: string;
                                /** Format: date-time */
                                completed_at: string | null;
                            }[];
                        };
                        attempt: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            session_id: string;
                            attempt_number: number;
                            submission_payload: {
                                answers: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                }[];
                            } | {
                                essay_text: string;
                                original_char_count: number;
                                truncated: boolean;
                            } | {
                                transcript_text: string | null;
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                duration_seconds: number | null;
                                audio_mime_type?: string | null;
                                audio_byte_length?: number | null;
                                original_char_count: number;
                                truncated: boolean;
                            };
                            transcript_text: string | null;
                            ai_feedback_payload: {
                                /** @enum {string} */
                                kind: "listening_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                audio_script: string | null;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "speaking_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                /** @enum {string} */
                                grading_mode: "ai_partial_rubric" | "ai_rubric";
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                pronunciation_evaluated: boolean;
                                pronunciation_disclaimer: string | null;
                                transcribed_text?: string | null;
                                criteria_evaluated: string[];
                                criteria_omitted: string[];
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                kind: "reading_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "writing_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            rubric_version: string | null;
                            criteria_evaluated: string[] | null;
                            criteria_omitted: string[] | null;
                            overall_band_estimate: number | null;
                            /** @enum {string} */
                            grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed";
                            provider_name: string | null;
                            model_name: string | null;
                            error_code: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            completed_at: string | null;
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
    AiPracticeController_submitAudioAttempt: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    audio: string;
                    transcript_text?: string;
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
                        session: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                            rubric_version: string;
                            resolved_rubric: {
                                version: string;
                                /** @enum {string} */
                                program: "legacy_internal" | "general_communication" | "ielts_academic";
                                title: string;
                                scale_min: number;
                                scale_max: number;
                                step: number;
                                unit_label: string;
                                /** @enum {string} */
                                aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                                /** @enum {string} */
                                review_status: "legacy" | "pending_specialist_review" | "approved";
                            };
                            rubric_criteria: {
                                /** Format: uuid */
                                id: string;
                                rubric_version: string;
                                /** @enum {string} */
                                skill: "listening" | "speaking" | "reading" | "writing";
                                task_code: string;
                                criterion_code: string;
                                title: string;
                                description: string;
                                display_order: number;
                                weight: number;
                            }[];
                            topic_title: string;
                            /** Format: uuid */
                            focus_goal_id: string | null;
                            /** Format: uuid */
                            source_lesson_error_id: string | null;
                            /** Format: uuid */
                            source_takeaway_id: string | null;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            prompt_payload: {
                                /** @enum {string} */
                                skill: "listening";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                instructions: string;
                                scenario_title: string;
                                context_preview: string;
                                segments: {
                                    speaker_label: string;
                                    text: string;
                                }[];
                                segment_count?: number;
                                speaker_labels?: string[];
                                audio_script?: string;
                                questions: {
                                    question_id: string;
                                    prompt: string;
                                    options: {
                                        /** @enum {string} */
                                        key: "A" | "B" | "C" | "D";
                                        text: string;
                                    }[];
                                    /** @enum {string} */
                                    correct_option?: "A" | "B" | "C" | "D";
                                    explanation?: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                skill: "speaking";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                prompt_title: string;
                                prompt_text: string;
                                cue_points: string[];
                                follow_up_questions: string[];
                                prep_seconds: number;
                                speaking_seconds: number;
                                model_outline: string[];
                            } | {
                                /** @enum {string} */
                                skill: "reading";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                instructions: string;
                                passage_title: string;
                                passage_text: string;
                                questions: {
                                    question_id: string;
                                    prompt: string;
                                    options: {
                                        /** @enum {string} */
                                        key: "A" | "B" | "C" | "D";
                                        text: string;
                                    }[];
                                    /** @enum {string} */
                                    correct_option?: "A" | "B" | "C" | "D";
                                    explanation?: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                skill: "writing";
                                topic_title: string;
                                /** @enum {string} */
                                difficulty_band: "foundation" | "core" | "stretch";
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                prompt_title: string;
                                prompt_text: string;
                                chart_notes: string | null;
                                checklist_hints: string[];
                                target_word_range: {
                                    min: number;
                                    max: number;
                                };
                            } | (null);
                            /** @enum {string} */
                            status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                            /** @enum {string} */
                            provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            model_name: string;
                            prompt_version: string;
                            source_context_hash: string;
                            error_code: string | null;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            expires_at: string | null;
                            attempts: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                session_id: string;
                                attempt_number: number;
                                submission_payload: {
                                    answers: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                    }[];
                                } | {
                                    essay_text: string;
                                    original_char_count: number;
                                    truncated: boolean;
                                } | {
                                    transcript_text: string | null;
                                    /** @enum {string} */
                                    input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                    duration_seconds: number | null;
                                    audio_mime_type?: string | null;
                                    audio_byte_length?: number | null;
                                    original_char_count: number;
                                    truncated: boolean;
                                };
                                transcript_text: string | null;
                                ai_feedback_payload: {
                                    /** @enum {string} */
                                    kind: "listening_feedback";
                                    correct_count: number;
                                    total_questions: number;
                                    score_percent: number;
                                    rubric_score: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    audio_script: string | null;
                                    question_results: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                        is_correct: boolean;
                                        explanation: string;
                                        /** @enum {string|null} */
                                        correct_option: "A" | "B" | "C" | "D" | null;
                                    }[];
                                    summary: string;
                                    delta_from_previous: number | null;
                                } | {
                                    /** @enum {string} */
                                    kind: "speaking_feedback";
                                    rubric_version: string;
                                    /** @enum {string} */
                                    part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                    /** @enum {string} */
                                    grading_mode: "ai_partial_rubric" | "ai_rubric";
                                    /** @enum {string} */
                                    input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                    pronunciation_evaluated: boolean;
                                    pronunciation_disclaimer: string | null;
                                    transcribed_text?: string | null;
                                    criteria_evaluated: string[];
                                    criteria_omitted: string[];
                                    overall_score: number;
                                    score_percent: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    criterion_scores: {
                                        criterion_code: string;
                                        title: string;
                                        score: number;
                                        rationale: string;
                                        evidence_quote: string;
                                    }[];
                                    strengths: string[];
                                    errors: {
                                        /** @enum {string} */
                                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                        quote: string;
                                        correction: string;
                                        explanation: string;
                                    }[];
                                    next_steps: string[];
                                    overall_comment: string;
                                    previous_score: number | null;
                                    delta_from_previous: number | null;
                                    usage: {
                                        input_tokens: number;
                                        output_tokens: number;
                                        latency_ms: number;
                                    };
                                } | {
                                    /** @enum {string} */
                                    kind: "reading_feedback";
                                    correct_count: number;
                                    total_questions: number;
                                    score_percent: number;
                                    rubric_score: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    question_results: {
                                        question_id: string;
                                        /** @enum {string} */
                                        selected_option: "A" | "B" | "C" | "D";
                                        is_correct: boolean;
                                        explanation: string;
                                        /** @enum {string|null} */
                                        correct_option: "A" | "B" | "C" | "D" | null;
                                    }[];
                                    summary: string;
                                    delta_from_previous: number | null;
                                } | {
                                    /** @enum {string} */
                                    kind: "writing_feedback";
                                    rubric_version: string;
                                    /** @enum {string} */
                                    writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                    overall_score: number;
                                    score_percent: number;
                                    unit_label: string;
                                    scale_min: number;
                                    scale_max: number;
                                    criterion_scores: {
                                        criterion_code: string;
                                        title: string;
                                        score: number;
                                        rationale: string;
                                        evidence_quote: string;
                                    }[];
                                    strengths: string[];
                                    errors: {
                                        /** @enum {string} */
                                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                        quote: string;
                                        correction: string;
                                        explanation: string;
                                    }[];
                                    next_steps: string[];
                                    overall_comment: string;
                                    previous_score: number | null;
                                    delta_from_previous: number | null;
                                    usage: {
                                        input_tokens: number;
                                        output_tokens: number;
                                        latency_ms: number;
                                    };
                                } | (null);
                                rubric_version: string | null;
                                criteria_evaluated: string[] | null;
                                criteria_omitted: string[] | null;
                                overall_band_estimate: number | null;
                                /** @enum {string} */
                                grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                                /** @enum {string} */
                                status: "queued" | "running" | "succeeded" | "failed";
                                provider_name: string | null;
                                model_name: string | null;
                                error_code: string | null;
                                /** Format: date-time */
                                created_at: string;
                                /** Format: date-time */
                                completed_at: string | null;
                            }[];
                        };
                        attempt: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            session_id: string;
                            attempt_number: number;
                            submission_payload: {
                                answers: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                }[];
                            } | {
                                essay_text: string;
                                original_char_count: number;
                                truncated: boolean;
                            } | {
                                transcript_text: string | null;
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                duration_seconds: number | null;
                                audio_mime_type?: string | null;
                                audio_byte_length?: number | null;
                                original_char_count: number;
                                truncated: boolean;
                            };
                            transcript_text: string | null;
                            ai_feedback_payload: {
                                /** @enum {string} */
                                kind: "listening_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                audio_script: string | null;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "speaking_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                /** @enum {string} */
                                grading_mode: "ai_partial_rubric" | "ai_rubric";
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                pronunciation_evaluated: boolean;
                                pronunciation_disclaimer: string | null;
                                transcribed_text?: string | null;
                                criteria_evaluated: string[];
                                criteria_omitted: string[];
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                kind: "reading_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "writing_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            rubric_version: string | null;
                            criteria_evaluated: string[] | null;
                            criteria_omitted: string[] | null;
                            overall_band_estimate: number | null;
                            /** @enum {string} */
                            grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed";
                            provider_name: string | null;
                            model_name: string | null;
                            error_code: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            completed_at: string | null;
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
    AiPracticeController_completeSession: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        /** @enum {string} */
                        mode: "diagnostic_warmup" | "error_drill" | "skill_practice" | "goal_rehearsal";
                        rubric_version: string;
                        resolved_rubric: {
                            version: string;
                            /** @enum {string} */
                            program: "legacy_internal" | "general_communication" | "ielts_academic";
                            title: string;
                            scale_min: number;
                            scale_max: number;
                            step: number;
                            unit_label: string;
                            /** @enum {string} */
                            aggregation_rule: "direct_skill" | "mean_integer" | "mean_half_band";
                            /** @enum {string} */
                            review_status: "legacy" | "pending_specialist_review" | "approved";
                        };
                        rubric_criteria: {
                            /** Format: uuid */
                            id: string;
                            rubric_version: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            task_code: string;
                            criterion_code: string;
                            title: string;
                            description: string;
                            display_order: number;
                            weight: number;
                        }[];
                        topic_title: string;
                        /** Format: uuid */
                        focus_goal_id: string | null;
                        /** Format: uuid */
                        source_lesson_error_id: string | null;
                        /** Format: uuid */
                        source_takeaway_id: string | null;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        prompt_payload: {
                            /** @enum {string} */
                            skill: "listening";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            instructions: string;
                            scenario_title: string;
                            context_preview: string;
                            segments: {
                                speaker_label: string;
                                text: string;
                            }[];
                            segment_count?: number;
                            speaker_labels?: string[];
                            audio_script?: string;
                            questions: {
                                question_id: string;
                                prompt: string;
                                options: {
                                    /** @enum {string} */
                                    key: "A" | "B" | "C" | "D";
                                    text: string;
                                }[];
                                /** @enum {string} */
                                correct_option?: "A" | "B" | "C" | "D";
                                explanation?: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            skill: "speaking";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            /** @enum {string} */
                            part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                            prompt_title: string;
                            prompt_text: string;
                            cue_points: string[];
                            follow_up_questions: string[];
                            prep_seconds: number;
                            speaking_seconds: number;
                            model_outline: string[];
                        } | {
                            /** @enum {string} */
                            skill: "reading";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            instructions: string;
                            passage_title: string;
                            passage_text: string;
                            questions: {
                                question_id: string;
                                prompt: string;
                                options: {
                                    /** @enum {string} */
                                    key: "A" | "B" | "C" | "D";
                                    text: string;
                                }[];
                                /** @enum {string} */
                                correct_option?: "A" | "B" | "C" | "D";
                                explanation?: string;
                            }[];
                        } | {
                            /** @enum {string} */
                            skill: "writing";
                            topic_title: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            /** @enum {string} */
                            writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                            prompt_title: string;
                            prompt_text: string;
                            chart_notes: string | null;
                            checklist_hints: string[];
                            target_word_range: {
                                min: number;
                                max: number;
                            };
                        } | (null);
                        /** @enum {string} */
                        status: "queued" | "ready" | "in_progress" | "completed" | "failed" | "expired";
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        prompt_version: string;
                        source_context_hash: string;
                        error_code: string | null;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        expires_at: string | null;
                        attempts: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            session_id: string;
                            attempt_number: number;
                            submission_payload: {
                                answers: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                }[];
                            } | {
                                essay_text: string;
                                original_char_count: number;
                                truncated: boolean;
                            } | {
                                transcript_text: string | null;
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                duration_seconds: number | null;
                                audio_mime_type?: string | null;
                                audio_byte_length?: number | null;
                                original_char_count: number;
                                truncated: boolean;
                            };
                            transcript_text: string | null;
                            ai_feedback_payload: {
                                /** @enum {string} */
                                kind: "listening_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                audio_script: string | null;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "speaking_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                part_kind: "part1_interview" | "part2_cue_card" | "part3_discussion" | "roleplay_scenario";
                                /** @enum {string} */
                                grading_mode: "ai_partial_rubric" | "ai_rubric";
                                /** @enum {string} */
                                input_modality: "speech_recognition" | "typed_fallback" | "audio_upload";
                                pronunciation_evaluated: boolean;
                                pronunciation_disclaimer: string | null;
                                transcribed_text?: string | null;
                                criteria_evaluated: string[];
                                criteria_omitted: string[];
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | {
                                /** @enum {string} */
                                kind: "reading_feedback";
                                correct_count: number;
                                total_questions: number;
                                score_percent: number;
                                rubric_score: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                question_results: {
                                    question_id: string;
                                    /** @enum {string} */
                                    selected_option: "A" | "B" | "C" | "D";
                                    is_correct: boolean;
                                    explanation: string;
                                    /** @enum {string|null} */
                                    correct_option: "A" | "B" | "C" | "D" | null;
                                }[];
                                summary: string;
                                delta_from_previous: number | null;
                            } | {
                                /** @enum {string} */
                                kind: "writing_feedback";
                                rubric_version: string;
                                /** @enum {string} */
                                writing_task_type: "general_writing" | "ielts_writing_task1" | "ielts_writing_task2";
                                overall_score: number;
                                score_percent: number;
                                unit_label: string;
                                scale_min: number;
                                scale_max: number;
                                criterion_scores: {
                                    criterion_code: string;
                                    title: string;
                                    score: number;
                                    rationale: string;
                                    evidence_quote: string;
                                }[];
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                                    quote: string;
                                    correction: string;
                                    explanation: string;
                                }[];
                                next_steps: string[];
                                overall_comment: string;
                                previous_score: number | null;
                                delta_from_previous: number | null;
                                usage: {
                                    input_tokens: number;
                                    output_tokens: number;
                                    latency_ms: number;
                                };
                            } | (null);
                            rubric_version: string | null;
                            criteria_evaluated: string[] | null;
                            criteria_omitted: string[] | null;
                            overall_band_estimate: number | null;
                            /** @enum {string} */
                            grading_mode: "deterministic" | "ai_rubric" | "ai_partial_rubric" | "failed";
                            /** @enum {string} */
                            status: "queued" | "running" | "succeeded" | "failed";
                            provider_name: string | null;
                            model_name: string | null;
                            error_code: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            completed_at: string | null;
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
    AiPracticeController_listReviewCards: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                enrollment_id: string;
                status?: "active" | "mastered" | "archived";
                skill?: "listening" | "speaking" | "reading" | "writing";
                source_type?: "lesson_error" | "lesson_takeaway" | "ai_practice_error" | "learner_saved" | "teacher_pushed";
                learning_plan_item_id?: string;
                q?: string;
                due_only?: "true" | "false";
                sort?: "due_asc" | "recent";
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
                            /** @enum {string} */
                            source_type: "lesson_error" | "lesson_takeaway" | "ai_practice_error" | "learner_saved" | "teacher_pushed";
                            /** Format: uuid */
                            source_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                            prompt_front: string;
                            answer_back: string;
                            example_sentence: string | null;
                            /** Format: uuid */
                            learning_plan_item_id: string | null;
                            leitner_box: number;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: date-time */
                            last_reviewed_at: string | null;
                            repetitions: number;
                            lapses: number;
                            /** @enum {string} */
                            status: "active" | "mastered" | "archived";
                            is_due: boolean;
                            /** @enum {string} */
                            fsrs_state: "new" | "learning" | "review" | "relearning";
                            fsrs_stability: number;
                            fsrs_difficulty: number;
                            fsrs_retrievability: number;
                            interval_previews: {
                                again: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                hard: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                good: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                easy: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                            };
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                        }[];
                        next_cursor: string | null;
                        summary: {
                            due_count: number;
                            active_count: number;
                            mastered_count: number;
                            archived_count: number;
                            box_counts: {
                                box_1: number;
                                box_2: number;
                                box_3: number;
                                box_4: number;
                                box_5: number;
                            };
                            fsrs_counts: {
                                new_count: number;
                                learning_count: number;
                                review_count: number;
                                relearning_count: number;
                            };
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
    AiPracticeController_createReviewCard: {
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
                    enrollment_id: string;
                    /** @enum {string} */
                    skill: "listening" | "speaking" | "reading" | "writing";
                    /** @enum {string} */
                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                    prompt_front: string;
                    answer_back: string;
                    example_sentence?: string | null;
                    /** Format: uuid */
                    learning_plan_item_id?: string | null;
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
                        card: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            source_type: "lesson_error" | "lesson_takeaway" | "ai_practice_error" | "learner_saved" | "teacher_pushed";
                            /** Format: uuid */
                            source_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                            prompt_front: string;
                            answer_back: string;
                            example_sentence: string | null;
                            /** Format: uuid */
                            learning_plan_item_id: string | null;
                            leitner_box: number;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: date-time */
                            last_reviewed_at: string | null;
                            repetitions: number;
                            lapses: number;
                            /** @enum {string} */
                            status: "active" | "mastered" | "archived";
                            is_due: boolean;
                            /** @enum {string} */
                            fsrs_state: "new" | "learning" | "review" | "relearning";
                            fsrs_stability: number;
                            fsrs_difficulty: number;
                            fsrs_retrievability: number;
                            interval_previews: {
                                again: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                hard: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                good: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                easy: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                            };
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                        };
                        summary: {
                            due_count: number;
                            active_count: number;
                            mastered_count: number;
                            archived_count: number;
                            box_counts: {
                                box_1: number;
                                box_2: number;
                                box_3: number;
                                box_4: number;
                                box_5: number;
                            };
                            fsrs_counts: {
                                new_count: number;
                                learning_count: number;
                                review_count: number;
                                relearning_count: number;
                            };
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
    AiPracticeController_patchReviewCard: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    prompt_front?: string;
                    answer_back?: string;
                    example_sentence?: string | null;
                    /** @enum {string} */
                    skill?: "listening" | "speaking" | "reading" | "writing";
                    /** @enum {string} */
                    category?: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                    /** Format: uuid */
                    learning_plan_item_id?: string | null;
                    /** @enum {string} */
                    status?: "active" | "archived";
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
                        card: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            source_type: "lesson_error" | "lesson_takeaway" | "ai_practice_error" | "learner_saved" | "teacher_pushed";
                            /** Format: uuid */
                            source_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                            prompt_front: string;
                            answer_back: string;
                            example_sentence: string | null;
                            /** Format: uuid */
                            learning_plan_item_id: string | null;
                            leitner_box: number;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: date-time */
                            last_reviewed_at: string | null;
                            repetitions: number;
                            lapses: number;
                            /** @enum {string} */
                            status: "active" | "mastered" | "archived";
                            is_due: boolean;
                            /** @enum {string} */
                            fsrs_state: "new" | "learning" | "review" | "relearning";
                            fsrs_stability: number;
                            fsrs_difficulty: number;
                            fsrs_retrievability: number;
                            interval_previews: {
                                again: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                hard: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                good: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                easy: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                            };
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                        };
                        summary: {
                            due_count: number;
                            active_count: number;
                            mastered_count: number;
                            archived_count: number;
                            box_counts: {
                                box_1: number;
                                box_2: number;
                                box_3: number;
                                box_4: number;
                                box_5: number;
                            };
                            fsrs_counts: {
                                new_count: number;
                                learning_count: number;
                                review_count: number;
                                relearning_count: number;
                            };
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
    AiPracticeController_reviewCard: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    rating: "again" | "hard" | "good" | "easy";
                    /** @enum {string} */
                    recall_mode?: "flip" | "cloze" | "typed";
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
                        card: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            source_type: "lesson_error" | "lesson_takeaway" | "ai_practice_error" | "learner_saved" | "teacher_pushed";
                            /** Format: uuid */
                            source_id: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                            prompt_front: string;
                            answer_back: string;
                            example_sentence: string | null;
                            /** Format: uuid */
                            learning_plan_item_id: string | null;
                            leitner_box: number;
                            /** Format: date-time */
                            due_at: string;
                            /** Format: date-time */
                            last_reviewed_at: string | null;
                            repetitions: number;
                            lapses: number;
                            /** @enum {string} */
                            status: "active" | "mastered" | "archived";
                            is_due: boolean;
                            /** @enum {string} */
                            fsrs_state: "new" | "learning" | "review" | "relearning";
                            fsrs_stability: number;
                            fsrs_difficulty: number;
                            fsrs_retrievability: number;
                            interval_previews: {
                                again: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                hard: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                good: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                                easy: {
                                    interval_days: number;
                                    interval_minutes: number;
                                    /** Format: date-time */
                                    due_at: string;
                                    /** @enum {string} */
                                    next_state: "new" | "learning" | "review" | "relearning";
                                };
                            };
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                        };
                        previous_box: number;
                        next_box: number;
                        interval_days: number;
                        interval_minutes: number;
                        /** @enum {string} */
                        fsrs_state: "new" | "learning" | "review" | "relearning";
                        fsrs_stability: number;
                        fsrs_difficulty: number;
                        summary: {
                            due_count: number;
                            active_count: number;
                            mastered_count: number;
                            archived_count: number;
                            box_counts: {
                                box_1: number;
                                box_2: number;
                                box_3: number;
                                box_4: number;
                                box_5: number;
                            };
                            fsrs_counts: {
                                new_count: number;
                                learning_count: number;
                                review_count: number;
                                relearning_count: number;
                            };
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
    AiSettingsController_get: {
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
                        ai_enabled: boolean;
                        /** @enum {string} */
                        execution_mode: "fixture" | "live" | "disabled";
                        /** @enum {string} */
                        provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        api_url: string | null;
                        model: string;
                        daily_user_limit: number;
                        learner_daily_limit: number;
                        max_input_chars: number;
                        max_audio_bytes: number;
                        /** @enum {string} */
                        audio_mode: "browser_only" | "provider_audio";
                        /** @enum {string} */
                        consent_default: "allowed" | "required";
                        tts_model: string | null;
                        tts_voice: string | null;
                        tts_api_url: string | null;
                        timeout_ms: number;
                        has_overrides: boolean;
                        api_key_configured: boolean;
                        /** @enum {string} */
                        api_key_source: "database" | "env" | "none";
                        api_key_hint: string | null;
                        api_key_unreadable: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
                        updated_by_name: string | null;
                        defaults: {
                            ai_enabled: boolean;
                            /** @enum {string} */
                            execution_mode: "fixture" | "live" | "disabled";
                            /** @enum {string} */
                            provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            api_url: string | null;
                            model: string;
                            daily_user_limit: number;
                            learner_daily_limit: number;
                            max_input_chars: number;
                            max_audio_bytes: number;
                            /** @enum {string} */
                            audio_mode: "browser_only" | "provider_audio";
                            /** @enum {string} */
                            consent_default: "allowed" | "required";
                            tts_model: string | null;
                            tts_voice: string | null;
                            tts_api_url: string | null;
                            timeout_ms: number;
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
    AiSettingsController_update: {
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
                    ai_enabled: boolean;
                    /** @enum {string} */
                    execution_mode: "fixture" | "live" | "disabled";
                    /** @enum {string} */
                    provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                    api_url: string | null;
                    api_key?: string;
                    clear_api_key?: boolean;
                    model: string;
                    daily_user_limit: number;
                    learner_daily_limit: number;
                    max_input_chars: number;
                    max_audio_bytes: number;
                    /** @enum {string} */
                    audio_mode: "browser_only" | "provider_audio";
                    /** @enum {string} */
                    consent_default: "allowed" | "required";
                    tts_model: string | null;
                    tts_voice: string | null;
                    tts_api_url: string | null;
                    timeout_ms: number;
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
                        ai_enabled: boolean;
                        /** @enum {string} */
                        execution_mode: "fixture" | "live" | "disabled";
                        /** @enum {string} */
                        provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        api_url: string | null;
                        model: string;
                        daily_user_limit: number;
                        learner_daily_limit: number;
                        max_input_chars: number;
                        max_audio_bytes: number;
                        /** @enum {string} */
                        audio_mode: "browser_only" | "provider_audio";
                        /** @enum {string} */
                        consent_default: "allowed" | "required";
                        tts_model: string | null;
                        tts_voice: string | null;
                        tts_api_url: string | null;
                        timeout_ms: number;
                        has_overrides: boolean;
                        api_key_configured: boolean;
                        /** @enum {string} */
                        api_key_source: "database" | "env" | "none";
                        api_key_hint: string | null;
                        api_key_unreadable: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
                        updated_by_name: string | null;
                        defaults: {
                            ai_enabled: boolean;
                            /** @enum {string} */
                            execution_mode: "fixture" | "live" | "disabled";
                            /** @enum {string} */
                            provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            api_url: string | null;
                            model: string;
                            daily_user_limit: number;
                            learner_daily_limit: number;
                            max_input_chars: number;
                            max_audio_bytes: number;
                            /** @enum {string} */
                            audio_mode: "browser_only" | "provider_audio";
                            /** @enum {string} */
                            consent_default: "allowed" | "required";
                            tts_model: string | null;
                            tts_voice: string | null;
                            tts_api_url: string | null;
                            timeout_ms: number;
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
    AiSettingsController_reset: {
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
                        ai_enabled: boolean;
                        /** @enum {string} */
                        execution_mode: "fixture" | "live" | "disabled";
                        /** @enum {string} */
                        provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        api_url: string | null;
                        model: string;
                        daily_user_limit: number;
                        learner_daily_limit: number;
                        max_input_chars: number;
                        max_audio_bytes: number;
                        /** @enum {string} */
                        audio_mode: "browser_only" | "provider_audio";
                        /** @enum {string} */
                        consent_default: "allowed" | "required";
                        tts_model: string | null;
                        tts_voice: string | null;
                        tts_api_url: string | null;
                        timeout_ms: number;
                        has_overrides: boolean;
                        api_key_configured: boolean;
                        /** @enum {string} */
                        api_key_source: "database" | "env" | "none";
                        api_key_hint: string | null;
                        api_key_unreadable: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
                        updated_by_name: string | null;
                        defaults: {
                            ai_enabled: boolean;
                            /** @enum {string} */
                            execution_mode: "fixture" | "live" | "disabled";
                            /** @enum {string} */
                            provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            api_url: string | null;
                            model: string;
                            daily_user_limit: number;
                            learner_daily_limit: number;
                            max_input_chars: number;
                            max_audio_bytes: number;
                            /** @enum {string} */
                            audio_mode: "browser_only" | "provider_audio";
                            /** @enum {string} */
                            consent_default: "allowed" | "required";
                            tts_model: string | null;
                            tts_voice: string | null;
                            tts_api_url: string | null;
                            timeout_ms: number;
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
    AiSettingsController_test: {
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
                    execution_mode?: "fixture" | "live" | "disabled";
                    /** @enum {string} */
                    provider?: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                    api_url?: string | null;
                    api_key?: string;
                    model?: string;
                    timeout_ms?: number;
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
                        ok: boolean;
                        /** @enum {string} */
                        provider: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model: string;
                        latency_ms: number;
                        message: string;
                        error_code: string | null;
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
    AiConversationController_list: {
        parameters: {
            query: {
                limit?: number;
                cursor?: string;
                enrollment_id: string;
                status?: "active" | "completed" | "abandoned";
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
                            /** @enum {string} */
                            scenario_kind: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                            topic_title: string;
                            persona_name: string;
                            /** @enum {string} */
                            difficulty_band: "foundation" | "core" | "stretch";
                            target_phrases: string[];
                            /** @enum {string} */
                            status: "active" | "completed" | "abandoned";
                            turn_count: number;
                            student_turn_count: number;
                            max_student_turns: number;
                            summary_payload: {
                                estimated_score: number;
                                scale_max: number;
                                unit_label: string;
                                cefr_level: string;
                                overall_comment_vi: string;
                                strengths: string[];
                                errors: {
                                    /** @enum {string} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence";
                                    learner_expression: string;
                                    corrected_expression: string;
                                    explanation: string;
                                }[];
                                takeaways: string[];
                                next_focus_vi: string;
                                created_review_cards_count: number;
                            } | null;
                            /** @enum {string} */
                            provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                            model_name: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            completed_at: string | null;
                            turns: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                conversation_id: string;
                                turn_number: number;
                                /** @enum {string} */
                                speaker: "assistant" | "student";
                                content_text: string;
                                /** @enum {string|null} */
                                input_modality: "voice_audio" | "speech_recognition" | "typed" | null;
                                micro_correction: {
                                    has_error: boolean;
                                    /** @enum {string|null} */
                                    category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence" | null;
                                    natural_version: string | null;
                                    short_tip_vi: string | null;
                                } | null;
                                vietnamese_hint: string | null;
                                suggested_replies: string[];
                                /** Format: date-time */
                                created_at: string;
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
    AiConversationController_create: {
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
                    enrollment_id: string;
                    /**
                     * @default weakness_focus
                     * @enum {string}
                     */
                    scenario_kind?: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                    /**
                     * @default core
                     * @enum {string}
                     */
                    difficulty_band?: "foundation" | "core" | "stretch";
                    topic_hint?: string;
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
                        /** @enum {string} */
                        scenario_kind: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                        topic_title: string;
                        persona_name: string;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        target_phrases: string[];
                        /** @enum {string} */
                        status: "active" | "completed" | "abandoned";
                        turn_count: number;
                        student_turn_count: number;
                        max_student_turns: number;
                        summary_payload: {
                            estimated_score: number;
                            scale_max: number;
                            unit_label: string;
                            cefr_level: string;
                            overall_comment_vi: string;
                            strengths: string[];
                            errors: {
                                /** @enum {string} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence";
                                learner_expression: string;
                                corrected_expression: string;
                                explanation: string;
                            }[];
                            takeaways: string[];
                            next_focus_vi: string;
                            created_review_cards_count: number;
                        } | null;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        completed_at: string | null;
                        turns: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            conversation_id: string;
                            turn_number: number;
                            /** @enum {string} */
                            speaker: "assistant" | "student";
                            content_text: string;
                            /** @enum {string|null} */
                            input_modality: "voice_audio" | "speech_recognition" | "typed" | null;
                            micro_correction: {
                                has_error: boolean;
                                /** @enum {string|null} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence" | null;
                                natural_version: string | null;
                                short_tip_vi: string | null;
                            } | null;
                            vietnamese_hint: string | null;
                            suggested_replies: string[];
                            /** Format: date-time */
                            created_at: string;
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
    AiConversationController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        /** @enum {string} */
                        scenario_kind: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                        topic_title: string;
                        persona_name: string;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        target_phrases: string[];
                        /** @enum {string} */
                        status: "active" | "completed" | "abandoned";
                        turn_count: number;
                        student_turn_count: number;
                        max_student_turns: number;
                        summary_payload: {
                            estimated_score: number;
                            scale_max: number;
                            unit_label: string;
                            cefr_level: string;
                            overall_comment_vi: string;
                            strengths: string[];
                            errors: {
                                /** @enum {string} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence";
                                learner_expression: string;
                                corrected_expression: string;
                                explanation: string;
                            }[];
                            takeaways: string[];
                            next_focus_vi: string;
                            created_review_cards_count: number;
                        } | null;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        completed_at: string | null;
                        turns: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            conversation_id: string;
                            turn_number: number;
                            /** @enum {string} */
                            speaker: "assistant" | "student";
                            content_text: string;
                            /** @enum {string|null} */
                            input_modality: "voice_audio" | "speech_recognition" | "typed" | null;
                            micro_correction: {
                                has_error: boolean;
                                /** @enum {string|null} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence" | null;
                                natural_version: string | null;
                                short_tip_vi: string | null;
                            } | null;
                            vietnamese_hint: string | null;
                            suggested_replies: string[];
                            /** Format: date-time */
                            created_at: string;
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
    AiConversationController_sendTurn: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    content_text: string;
                    /**
                     * @default typed
                     * @enum {string}
                     */
                    input_modality?: "speech_recognition" | "typed";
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
                        /** @enum {string} */
                        scenario_kind: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                        topic_title: string;
                        persona_name: string;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        target_phrases: string[];
                        /** @enum {string} */
                        status: "active" | "completed" | "abandoned";
                        turn_count: number;
                        student_turn_count: number;
                        max_student_turns: number;
                        summary_payload: {
                            estimated_score: number;
                            scale_max: number;
                            unit_label: string;
                            cefr_level: string;
                            overall_comment_vi: string;
                            strengths: string[];
                            errors: {
                                /** @enum {string} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence";
                                learner_expression: string;
                                corrected_expression: string;
                                explanation: string;
                            }[];
                            takeaways: string[];
                            next_focus_vi: string;
                            created_review_cards_count: number;
                        } | null;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        completed_at: string | null;
                        turns: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            conversation_id: string;
                            turn_number: number;
                            /** @enum {string} */
                            speaker: "assistant" | "student";
                            content_text: string;
                            /** @enum {string|null} */
                            input_modality: "voice_audio" | "speech_recognition" | "typed" | null;
                            micro_correction: {
                                has_error: boolean;
                                /** @enum {string|null} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence" | null;
                                natural_version: string | null;
                                short_tip_vi: string | null;
                            } | null;
                            vietnamese_hint: string | null;
                            suggested_replies: string[];
                            /** Format: date-time */
                            created_at: string;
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
    AiConversationController_sendAudioTurn: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    audio: string;
                    transcript_text?: string;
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
                        /** @enum {string} */
                        scenario_kind: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                        topic_title: string;
                        persona_name: string;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        target_phrases: string[];
                        /** @enum {string} */
                        status: "active" | "completed" | "abandoned";
                        turn_count: number;
                        student_turn_count: number;
                        max_student_turns: number;
                        summary_payload: {
                            estimated_score: number;
                            scale_max: number;
                            unit_label: string;
                            cefr_level: string;
                            overall_comment_vi: string;
                            strengths: string[];
                            errors: {
                                /** @enum {string} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence";
                                learner_expression: string;
                                corrected_expression: string;
                                explanation: string;
                            }[];
                            takeaways: string[];
                            next_focus_vi: string;
                            created_review_cards_count: number;
                        } | null;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        completed_at: string | null;
                        turns: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            conversation_id: string;
                            turn_number: number;
                            /** @enum {string} */
                            speaker: "assistant" | "student";
                            content_text: string;
                            /** @enum {string|null} */
                            input_modality: "voice_audio" | "speech_recognition" | "typed" | null;
                            micro_correction: {
                                has_error: boolean;
                                /** @enum {string|null} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence" | null;
                                natural_version: string | null;
                                short_tip_vi: string | null;
                            } | null;
                            vietnamese_hint: string | null;
                            suggested_replies: string[];
                            /** Format: date-time */
                            created_at: string;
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
    AiConversationController_getTurnAudio: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                turnId: string;
            };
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
                        conversation_id: string;
                        /** Format: uuid */
                        turn_id: string;
                        /** @enum {string} */
                        mime_type: "audio/wav";
                        duration_seconds: number;
                        audio_base64: string;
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
    AiConversationController_finish: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        /** @enum {string} */
                        scenario_kind: "weakness_focus" | "daily_life" | "workplace" | "ielts_speaking" | "free_talk";
                        topic_title: string;
                        persona_name: string;
                        /** @enum {string} */
                        difficulty_band: "foundation" | "core" | "stretch";
                        target_phrases: string[];
                        /** @enum {string} */
                        status: "active" | "completed" | "abandoned";
                        turn_count: number;
                        student_turn_count: number;
                        max_student_turns: number;
                        summary_payload: {
                            estimated_score: number;
                            scale_max: number;
                            unit_label: string;
                            cefr_level: string;
                            overall_comment_vi: string;
                            strengths: string[];
                            errors: {
                                /** @enum {string} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence";
                                learner_expression: string;
                                corrected_expression: string;
                                explanation: string;
                            }[];
                            takeaways: string[];
                            next_focus_vi: string;
                            created_review_cards_count: number;
                        } | null;
                        /** @enum {string} */
                        provider_name: "deterministic_fixture" | "openai_compatible" | "gemini_rest";
                        model_name: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        completed_at: string | null;
                        turns: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            conversation_id: string;
                            turn_number: number;
                            /** @enum {string} */
                            speaker: "assistant" | "student";
                            content_text: string;
                            /** @enum {string|null} */
                            input_modality: "voice_audio" | "speech_recognition" | "typed" | null;
                            micro_correction: {
                                has_error: boolean;
                                /** @enum {string|null} */
                                category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "coherence" | null;
                                natural_version: string | null;
                                short_tip_vi: string | null;
                            } | null;
                            vietnamese_hint: string | null;
                            suggested_replies: string[];
                            /** Format: date-time */
                            created_at: string;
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
    KnowledgeGraphController_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        course_title: string;
                        learner_label: string;
                        /** Format: date-time */
                        generated_at: string;
                        summary: {
                            total_nodes: number;
                            counts_by_state: {
                                mastered: number;
                                in_progress: number;
                                weak: number;
                                unassessed: number;
                            };
                            counts_by_skill: {
                                listening: number;
                                speaking: number;
                                reading: number;
                                writing: number;
                            };
                            at_risk_fsrs_count: number;
                            due_fsrs_count: number;
                            top_strengths: string[];
                            top_weaknesses: string[];
                            rubric_version: string;
                            rubric_title: string;
                        };
                        nodes: {
                            id: string;
                            label: string;
                            short_label: string;
                            /** @enum {string} */
                            kind: "center" | "skill" | "criterion" | "goal" | "fsrs_card" | "lesson_error" | "takeaway";
                            /** @enum {string|null} */
                            skill: "listening" | "speaking" | "reading" | "writing" | null;
                            /** @enum {string} */
                            mastery_state: "mastered" | "in_progress" | "weak" | "unassessed";
                            mastery_score: number | null;
                            hub: boolean;
                            x: number;
                            y: number;
                            z: number;
                            r: number;
                            category: string | null;
                            detail: {
                                subtitle: string;
                                original_text: string | null;
                                corrected_text: string | null;
                                explanation: string | null;
                                score_display: string | null;
                                fsrs_retrievability: number | null;
                                fsrs_stability_days: number | null;
                                fsrs_state: string | null;
                                fsrs_due: boolean | null;
                                lapses: number | null;
                                attainment: string | null;
                                error_count: number | null;
                            };
                            action: {
                                /** @enum {string} */
                                kind: "review_fsrs" | "practice_error" | "practice_goal" | "practice_skill" | "conversation_speaking" | "view_plan" | "none";
                                label: string;
                                /** @enum {string|null} */
                                skill: "listening" | "speaking" | "reading" | "writing" | null;
                                /** Format: uuid */
                                goal_id: string | null;
                                /** Format: uuid */
                                error_id: string | null;
                                /** Format: uuid */
                                takeaway_id: string | null;
                                topic_hint: string | null;
                            } | null;
                        }[];
                        edges: {
                            source: string;
                            target: string;
                            weight: 1 | 3;
                            /** @enum {string} */
                            relation: "hierarchy" | "cross_impact" | "evidence";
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
    LessonVocabController_listLessonVocabCards: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                            /** @enum {string} */
                            source_type: "teacher_pushed";
                            /** Format: uuid */
                            source_lesson_id: string;
                            /** Format: uuid */
                            created_by: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                            prompt_front: string;
                            answer_back: string;
                            example_sentence: string | null;
                            /** Format: uuid */
                            learning_plan_item_id: string | null;
                            leitner_box: number;
                            /** Format: date-time */
                            due_at: string;
                            /** @enum {string} */
                            status: "active" | "mastered" | "archived";
                            version: number;
                            /** Format: date-time */
                            created_at: string;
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
    LessonVocabController_pushLessonVocabCards: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    cards: {
                        prompt_front: string;
                        answer_back: string;
                        example_sentence?: string | null;
                        /** @enum {string} */
                        skill: "listening" | "speaking" | "reading" | "writing";
                        /** @enum {string} */
                        category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                        /** Format: uuid */
                        learning_plan_item_id?: string | null;
                    }[];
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
                        created_count: number;
                        skipped_duplicate_count: number;
                        items: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            enrollment_id: string;
                            /** Format: uuid */
                            student_id: string;
                            /** @enum {string} */
                            source_type: "teacher_pushed";
                            /** Format: uuid */
                            source_lesson_id: string;
                            /** Format: uuid */
                            created_by: string;
                            /** @enum {string} */
                            skill: "listening" | "speaking" | "reading" | "writing";
                            /** @enum {string} */
                            category: "pronunciation" | "grammar" | "vocabulary" | "fluency" | "comprehension" | "coherence";
                            prompt_front: string;
                            answer_back: string;
                            example_sentence: string | null;
                            /** Format: uuid */
                            learning_plan_item_id: string | null;
                            leitner_box: number;
                            /** Format: date-time */
                            due_at: string;
                            /** @enum {string} */
                            status: "active" | "mastered" | "archived";
                            version: number;
                            /** Format: date-time */
                            created_at: string;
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
    NotificationsController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                include_unread?: "true" | "false";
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
                            /** @enum {string} */
                            category?: "lesson_reminder" | "spaced_review" | "alert" | "general";
                        }[];
                        next_cursor: string | null;
                        unread_count?: number;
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
    NotificationsController_readAll: {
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
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        updated_count: number;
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
    NotificationsController_preferences: {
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
                        email_booking_enabled: boolean;
                        email_billing_enabled: boolean;
                        email_learning_enabled: boolean;
                        email_marketing_enabled: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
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
    NotificationsController_updatePreferences: {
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
                    email_booking_enabled?: boolean;
                    email_billing_enabled?: boolean;
                    email_learning_enabled?: boolean;
                    email_marketing_enabled?: boolean;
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
                        email_booking_enabled: boolean;
                        email_billing_enabled: boolean;
                        email_learning_enabled: boolean;
                        email_marketing_enabled: boolean;
                        version: number;
                        /** Format: date-time */
                        updated_at: string | null;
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
            path: {
                id: string;
            };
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
    AdminEmailOutboxController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                status?: "pending" | "sending" | "sent" | "failed" | "dead_letter";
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
                            user_id: string | null;
                            to_email: string;
                            template_key: string;
                            subject: string;
                            /** @enum {string} */
                            status: "pending" | "sending" | "sent" | "failed" | "dead_letter";
                            attempts: number;
                            max_attempts: number;
                            /** Format: date-time */
                            next_attempt_at: string;
                            last_error: string | null;
                            dedupe_key: string | null;
                            provider_message_id: string | null;
                            /** Format: date-time */
                            sent_at: string | null;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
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
    AdminEmailOutboxController_retry: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        user_id: string | null;
                        to_email: string;
                        template_key: string;
                        subject: string;
                        /** @enum {string} */
                        status: "pending" | "sending" | "sent" | "failed" | "dead_letter";
                        attempts: number;
                        max_attempts: number;
                        /** Format: date-time */
                        next_attempt_at: string;
                        last_error: string | null;
                        dedupe_key: string | null;
                        provider_message_id: string | null;
                        /** Format: date-time */
                        sent_at: string | null;
                        /** Format: date-time */
                        created_at: string;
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
    ChatController_listThreads: {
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
                            student_id: string;
                            /** Format: uuid */
                            teacher_id: string;
                            student_name: string;
                            teacher_name: string;
                            course_title: string;
                            /** Format: date-time */
                            last_message_at: string | null;
                            last_message_body: string | null;
                            /** Format: uuid */
                            last_message_sender_id: string | null;
                            unread_count: number;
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
    ChatController_listMessages: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
            };
            header?: never;
            path: {
                id: string;
            };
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
                            thread_id: string;
                            /** Format: uuid */
                            sender_id: string;
                            sender_name: string;
                            body: string;
                            /** Format: uuid */
                            attachment_id: string | null;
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
    ChatController_sendMessage: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    body: string;
                    /** Format: uuid */
                    attachment_id?: string;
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
                        thread_id: string;
                        /** Format: uuid */
                        sender_id: string;
                        sender_name: string;
                        body: string;
                        /** Format: uuid */
                        attachment_id: string | null;
                        /** Format: date-time */
                        read_at: string | null;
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
    ChatController_markRead: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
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
                        updated_count: number;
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
    TicketsController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                status?: "open" | "in_progress" | "waiting_user" | "resolved" | "closed";
                category?: "billing" | "scheduling" | "technical" | "teacher_change" | "complaint" | "other";
                priority?: "low" | "normal" | "high" | "urgent";
                assigned_to?: string;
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
                            ticket_code: string;
                            /** Format: uuid */
                            requester_id: string;
                            requester_name: string;
                            /** @enum {string} */
                            requester_role: "student" | "teacher";
                            /** @enum {string} */
                            category: "billing" | "scheduling" | "technical" | "teacher_change" | "complaint" | "other";
                            /** Format: uuid */
                            enrollment_id: string | null;
                            /** Format: uuid */
                            lesson_id: string | null;
                            subject: string;
                            /** @enum {string} */
                            status: "open" | "in_progress" | "waiting_user" | "resolved" | "closed";
                            /** @enum {string} */
                            priority: "low" | "normal" | "high" | "urgent";
                            /** Format: uuid */
                            assigned_to: string | null;
                            assigned_to_name: string | null;
                            /** Format: date-time */
                            sla_due_at: string;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            updated_at: string;
                            message_count: number;
                            /** Format: date-time */
                            last_message_at: string | null;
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
    TicketsController_create: {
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
                    category: "billing" | "scheduling" | "technical" | "teacher_change" | "complaint" | "other";
                    subject: string;
                    body: string;
                    /**
                     * @default normal
                     * @enum {string}
                     */
                    priority?: "low" | "normal" | "high" | "urgent";
                    /** Format: uuid */
                    enrollment_id?: string;
                    /** Format: uuid */
                    lesson_id?: string;
                    /** @enum {string} */
                    requester_role?: "student" | "teacher";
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
                        ticket_code: string;
                        /** Format: uuid */
                        requester_id: string;
                        requester_name: string;
                        /** @enum {string} */
                        requester_role: "student" | "teacher";
                        /** @enum {string} */
                        category: "billing" | "scheduling" | "technical" | "teacher_change" | "complaint" | "other";
                        /** Format: uuid */
                        enrollment_id: string | null;
                        /** Format: uuid */
                        lesson_id: string | null;
                        subject: string;
                        /** @enum {string} */
                        status: "open" | "in_progress" | "waiting_user" | "resolved" | "closed";
                        /** @enum {string} */
                        priority: "low" | "normal" | "high" | "urgent";
                        /** Format: uuid */
                        assigned_to: string | null;
                        assigned_to_name: string | null;
                        /** Format: date-time */
                        sla_due_at: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        message_count: number;
                        /** Format: date-time */
                        last_message_at: string | null;
                        messages: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            ticket_id: string;
                            /** Format: uuid */
                            author_id: string;
                            author_name: string;
                            is_internal_note: boolean;
                            body: string;
                            /** Format: date-time */
                            created_at: string;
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
    TicketsController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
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
                        ticket_code: string;
                        /** Format: uuid */
                        requester_id: string;
                        requester_name: string;
                        /** @enum {string} */
                        requester_role: "student" | "teacher";
                        /** @enum {string} */
                        category: "billing" | "scheduling" | "technical" | "teacher_change" | "complaint" | "other";
                        /** Format: uuid */
                        enrollment_id: string | null;
                        /** Format: uuid */
                        lesson_id: string | null;
                        subject: string;
                        /** @enum {string} */
                        status: "open" | "in_progress" | "waiting_user" | "resolved" | "closed";
                        /** @enum {string} */
                        priority: "low" | "normal" | "high" | "urgent";
                        /** Format: uuid */
                        assigned_to: string | null;
                        assigned_to_name: string | null;
                        /** Format: date-time */
                        sla_due_at: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        message_count: number;
                        /** Format: date-time */
                        last_message_at: string | null;
                        messages: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            ticket_id: string;
                            /** Format: uuid */
                            author_id: string;
                            author_name: string;
                            is_internal_note: boolean;
                            body: string;
                            /** Format: date-time */
                            created_at: string;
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
    TicketsController_patch: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    version: number;
                    /** @enum {string} */
                    status?: "open" | "in_progress" | "waiting_user" | "resolved" | "closed";
                    /** @enum {string} */
                    priority?: "low" | "normal" | "high" | "urgent";
                    /** Format: uuid */
                    assigned_to?: string | null;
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
                        ticket_code: string;
                        /** Format: uuid */
                        requester_id: string;
                        requester_name: string;
                        /** @enum {string} */
                        requester_role: "student" | "teacher";
                        /** @enum {string} */
                        category: "billing" | "scheduling" | "technical" | "teacher_change" | "complaint" | "other";
                        /** Format: uuid */
                        enrollment_id: string | null;
                        /** Format: uuid */
                        lesson_id: string | null;
                        subject: string;
                        /** @enum {string} */
                        status: "open" | "in_progress" | "waiting_user" | "resolved" | "closed";
                        /** @enum {string} */
                        priority: "low" | "normal" | "high" | "urgent";
                        /** Format: uuid */
                        assigned_to: string | null;
                        assigned_to_name: string | null;
                        /** Format: date-time */
                        sla_due_at: string;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        updated_at: string;
                        message_count: number;
                        /** Format: date-time */
                        last_message_at: string | null;
                        messages: {
                            /** Format: uuid */
                            id: string;
                            /** Format: uuid */
                            ticket_id: string;
                            /** Format: uuid */
                            author_id: string;
                            author_name: string;
                            is_internal_note: boolean;
                            body: string;
                            /** Format: date-time */
                            created_at: string;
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
    TicketsController_addMessage: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    body: string;
                    /** @default false */
                    is_internal_note?: boolean;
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
                        ticket_id: string;
                        /** Format: uuid */
                        author_id: string;
                        author_name: string;
                        is_internal_note: boolean;
                        body: string;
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
                                previous_version?: number;
                                previous_status?: string;
                                policy?: string;
                                revision?: number;
                                /** Format: uuid */
                                source_plan_id?: string;
                                shift_days?: number;
                                /** Format: uuid */
                                item_id?: string;
                                /** Format: uuid */
                                source_id?: string;
                                source_kind?: string;
                                /** Format: uuid */
                                supersedes_id?: string;
                                previous_score?: number | null;
                                new_score?: number;
                                attendance?: string;
                                mode?: string;
                                /** @enum {string} */
                                focus_skill?: "listening" | "speaking" | "reading" | "writing";
                                rubric_version?: string;
                                difficulty_band?: string;
                                /** Format: uuid */
                                session_id?: string;
                                attempt_number?: number;
                                grading_mode?: string;
                                leitner_box?: number;
                                rating?: string;
                                has_url?: boolean;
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
            path: {
                id: string;
            };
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
                            action: "learning_goal.links_updated" | "learning_goal.evidence_recorded" | "learning_plan.created" | "learning_plan.updated" | "learning_plan.published" | "learning_plan.retired" | "learning_plan.stage_progress_updated" | "learning_plan.adapted" | "assessment.created" | "assessment.updated" | "assessment.published" | "assessment.correction_created" | "assignment.created" | "submission.updated" | "submission.reviewed" | "submission.revision_requested" | "submission.revision_cancelled" | "reassessment.created" | "reassessment.completed" | "reassessment.cancelled" | "lesson.booked" | "lesson.cancelled" | "lesson.rescheduled" | "lesson.completed" | "lesson.meeting_updated" | "lesson_agenda.updated" | "lesson_note.updated" | "lesson_note.completed";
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
                                /** @enum {string} */
                                mode?: "pace_delay" | "skill_gap" | "accelerated";
                                shift_days?: number;
                                /** @enum {string} */
                                focus_skill?: "listening" | "speaking" | "reading" | "writing";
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
    AdmissionsController_list: {
        parameters: {
            query?: {
                limit?: number;
                cursor?: string;
                kind?: "student" | "tutor";
                status?: "pending" | "needs_information" | "accepted" | "rejected";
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
                            /** @enum {string} */
                            kind: "student" | "tutor";
                            display_name: string;
                            /** Format: email */
                            email: string;
                            motivation: string;
                            availability: string;
                            specialties: string | null;
                            experience_years: number | null;
                            profile_url: string | null;
                            /** @enum {string} */
                            status: "pending" | "needs_information" | "accepted" | "rejected";
                            review_note: string | null;
                            /** Format: uuid */
                            user_id: string | null;
                            has_applicant_password: boolean;
                            version: number;
                            /** Format: date-time */
                            created_at: string;
                            /** Format: date-time */
                            reviewed_at: string | null;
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
    AdmissionsController_submit: {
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
                    display_name: string;
                    /** Format: email */
                    email: string;
                    motivation: string;
                    availability: string;
                    /** @enum {boolean} */
                    consent: true;
                    /** @enum {string} */
                    kind: "student";
                    password?: string;
                } | {
                    display_name: string;
                    /** Format: email */
                    email: string;
                    motivation: string;
                    availability: string;
                    /** @enum {boolean} */
                    consent: true;
                    /** @enum {string} */
                    kind: "tutor";
                    specialties: string;
                    experience_years: number;
                    /** Format: uri */
                    profile_url?: string;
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
                        receipt_code: string;
                        /** @enum {string} */
                        status: "pending" | "needs_information" | "accepted" | "rejected";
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
    AdmissionsController_activate: {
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
                    token: string;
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
                        /** Format: email */
                        email: string;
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
    AdmissionsController_resend: {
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
    AdmissionsController_getResubmission: {
        parameters: {
            query?: {
                token?: string;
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
                        /** @enum {string} */
                        kind: "student" | "tutor";
                        display_name: string;
                        review_note: string | null;
                        motivation: string;
                        availability: string;
                        specialties: string | null;
                        experience_years: number | null;
                        profile_url: string | null;
                        /** Format: date-time */
                        expires_at: string;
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
    AdmissionsController_resubmit: {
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
                    token: string;
                    motivation: string;
                    availability: string;
                    specialties?: string;
                    experience_years?: number;
                    /** Format: uri */
                    profile_url?: string | null;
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
                        receipt_code: string;
                        /** @enum {string} */
                        status: "pending" | "needs_information" | "accepted" | "rejected";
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
    AdmissionsController_decide: {
        parameters: {
            query?: never;
            header: {
                "X-CSRF-Token": string;
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    status: "accepted";
                    version: number;
                    note: string;
                    temporary_password: string;
                } | {
                    /** @enum {string} */
                    status: "accepted";
                    version: number;
                    note: string;
                    /** @enum {boolean} */
                    email_verified: true;
                } | {
                    /** @enum {string} */
                    status: "needs_information" | "rejected";
                    version: number;
                    note: string;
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
                        /** @enum {string} */
                        kind: "student" | "tutor";
                        display_name: string;
                        /** Format: email */
                        email: string;
                        motivation: string;
                        availability: string;
                        specialties: string | null;
                        experience_years: number | null;
                        profile_url: string | null;
                        /** @enum {string} */
                        status: "pending" | "needs_information" | "accepted" | "rejected";
                        review_note: string | null;
                        /** Format: uuid */
                        user_id: string | null;
                        has_applicant_password: boolean;
                        version: number;
                        /** Format: date-time */
                        created_at: string;
                        /** Format: date-time */
                        reviewed_at: string | null;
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
    FirstConversationController_get: {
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
                        /** @enum {boolean} */
                        available: false;
                    } | {
                        /** @enum {boolean} */
                        available: true;
                        /** @enum {string} */
                        step: "goal" | "scenario" | "time" | "deadline" | "barrier" | "portrait" | "proposal" | "completed";
                        offer_pending: boolean;
                        version: number;
                        answers: {
                            /** @enum {string} */
                            goal?: "work" | "communication" | "study" | "ielts" | "travel" | "explore";
                            target_band?: number;
                            scenario?: string;
                            /** @enum {string|null} */
                            scenario_choice?: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other" | null;
                            capacity?: {
                                /** @enum {string} */
                                mode: "unknown";
                            } | {
                                /** @enum {string} */
                                mode: "known";
                                days: number | null;
                                minutes: number | null;
                            };
                            /** @enum {string|null} */
                            deadline?: "week" | "month" | "later" | "no_deadline" | null;
                            /** @enum {string|null} */
                            barrier?: "finding_words" | "confidence" | "listening" | "organizing" | "unsure" | null;
                        };
                        goal_hint: string | null;
                        guidance: {
                            sample: {
                                english: string;
                                vietnamese: string;
                            };
                            scenarios: {
                                /** @enum {string} */
                                id: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other";
                                label: string;
                                sample: {
                                    english: string;
                                    vietnamese: string;
                                };
                            }[];
                            /** @enum {string|null} */
                            suggested: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other" | null;
                        } | null;
                        assessment_enabled: boolean;
                        assessment_consent: boolean;
                        assessment_revision: number;
                        assessment_pending: boolean;
                        proposal: {
                            /** @enum {string} */
                            goal: "work" | "communication" | "study" | "ielts" | "travel" | "explore";
                            /** @enum {string} */
                            kind: "scheduled" | "optional";
                            reason: string;
                            activities: {
                                title: string;
                                instruction: string;
                                minutes: number | null;
                            }[];
                            basis?: {
                                /** @enum {string} */
                                mode: "context" | "listening" | "listening_speaking";
                                context_version: number;
                                assessment_revision: number;
                            };
                        } | null;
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
    FirstConversationController_update: {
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
                    action: "answer";
                    version: number;
                    answer: {
                        /** @enum {string} */
                        step: "goal";
                        /** @enum {string} */
                        goal: "work" | "communication" | "study" | "ielts" | "travel" | "explore";
                        target_band?: number;
                    } | {
                        /** @enum {string} */
                        step: "scenario";
                        scenario: string;
                        /** @enum {string|null} */
                        scenario_choice?: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other" | null;
                    } | {
                        /** @enum {string} */
                        step: "time";
                        capacity: {
                            /** @enum {string} */
                            mode: "unknown";
                        } | {
                            /** @enum {string} */
                            mode: "known";
                            days: number;
                            minutes: number;
                        };
                    } | {
                        /** @enum {string} */
                        step: "deadline";
                        /** @enum {string|null} */
                        deadline: "week" | "month" | "later" | "no_deadline" | null;
                    } | {
                        /** @enum {string} */
                        step: "barrier";
                        /** @enum {string|null} */
                        barrier: "finding_words" | "confidence" | "listening" | "organizing" | "unsure" | null;
                    };
                    /** @enum {boolean} */
                    include_context?: true;
                } | {
                    /** @enum {string} */
                    action: "back";
                    version: number;
                    draft?: {
                        /** @enum {string} */
                        step: "goal";
                        /** @enum {string} */
                        goal: "work" | "communication" | "study" | "ielts" | "travel" | "explore";
                        target_band?: number;
                    } | {
                        /** @enum {string} */
                        step: "scenario";
                        scenario: string;
                        /** @enum {string|null} */
                        scenario_choice?: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other" | null;
                    } | {
                        /** @enum {string} */
                        step: "time";
                        capacity: {
                            /** @enum {string} */
                            mode: "unknown";
                        } | {
                            /** @enum {string} */
                            mode: "known";
                            days: number | null;
                            minutes: number | null;
                        };
                    } | {
                        /** @enum {string} */
                        step: "deadline";
                        /** @enum {string|null} */
                        deadline: "week" | "month" | "later" | "no_deadline" | null;
                    } | {
                        /** @enum {string} */
                        step: "barrier";
                        /** @enum {string|null} */
                        barrier: "finding_words" | "confidence" | "listening" | "organizing" | "unsure" | null;
                    };
                } | {
                    /** @enum {string} */
                    action: "defer";
                    version: number;
                    draft?: {
                        /** @enum {string} */
                        step: "goal";
                        /** @enum {string} */
                        goal: "work" | "communication" | "study" | "ielts" | "travel" | "explore";
                        target_band?: number;
                    } | {
                        /** @enum {string} */
                        step: "scenario";
                        scenario: string;
                        /** @enum {string|null} */
                        scenario_choice?: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other" | null;
                    } | {
                        /** @enum {string} */
                        step: "time";
                        capacity: {
                            /** @enum {string} */
                            mode: "unknown";
                        } | {
                            /** @enum {string} */
                            mode: "known";
                            days: number | null;
                            minutes: number | null;
                        };
                    } | {
                        /** @enum {string} */
                        step: "deadline";
                        /** @enum {string|null} */
                        deadline: "week" | "month" | "later" | "no_deadline" | null;
                    } | {
                        /** @enum {string} */
                        step: "barrier";
                        /** @enum {string|null} */
                        barrier: "finding_words" | "confidence" | "listening" | "organizing" | "unsure" | null;
                    };
                } | {
                    /** @enum {string} */
                    action: "confirm";
                    version: number;
                    /** @enum {boolean} */
                    use_assessment?: true;
                } | {
                    /** @enum {string} */
                    action: "refresh_proposal";
                    version: number;
                } | {
                    /** @enum {string} */
                    action: "skip_context";
                    version: number;
                    draft?: {
                        /** @enum {string} */
                        step: "deadline";
                        /** @enum {string|null} */
                        deadline: "week" | "month" | "later" | "no_deadline" | null;
                    } | {
                        /** @enum {string} */
                        step: "barrier";
                        /** @enum {string|null} */
                        barrier: "finding_words" | "confidence" | "listening" | "organizing" | "unsure" | null;
                    };
                } | {
                    /** @enum {string} */
                    action: "edit";
                    version: number;
                    /** @enum {string} */
                    target?: "portrait";
                } | {
                    /** @enum {string} */
                    action: "update_portrait";
                    version: number;
                    answer: {
                        /** @enum {string} */
                        step: "goal";
                        /** @enum {string} */
                        goal: "work" | "communication" | "study" | "ielts" | "travel" | "explore";
                        target_band?: number;
                    } | {
                        /** @enum {string} */
                        step: "scenario";
                        scenario: string;
                        /** @enum {string|null} */
                        scenario_choice?: "work_interview" | "work_meeting" | "work_presentation" | "work_email" | "work_customer" | "communication_introduction" | "communication_small_talk" | "study_classroom" | "study_materials" | "ielts_speaking" | "ielts_listening" | "ielts_reading" | "ielts_writing" | "travel_directions" | "travel_check_in" | "other" | null;
                    } | {
                        /** @enum {string} */
                        step: "time";
                        capacity: {
                            /** @enum {string} */
                            mode: "unknown";
                        } | {
                            /** @enum {string} */
                            mode: "known";
                            days: number;
                            minutes: number;
                        };
                    } | {
                        /** @enum {string} */
                        step: "deadline";
                        /** @enum {string|null} */
                        deadline: "week" | "month" | "later" | "no_deadline" | null;
                    } | {
                        /** @enum {string} */
                        step: "barrier";
                        /** @enum {string|null} */
                        barrier: "finding_words" | "confidence" | "listening" | "organizing" | "unsure" | null;
                    };
                } | {
                    /** @enum {string} */
                    action: "complete";
                    version: number;
                };
            };
        };
        responses: {
            /** @description Onboarding session updated */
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
    FirstConversationAssessmentController_get: {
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
                        onboarding_step: "portrait" | "proposal" | "completed";
                        onboarding_version: number;
                        /** @enum {string} */
                        blueprint: "quick-check-v1";
                        /** @enum {string} */
                        speaking_mode: "live" | "fixture" | "unavailable";
                        listening: {
                            audio_path: string;
                            questions: {
                                /** @enum {string} */
                                id: "purpose" | "category" | "time" | "preparation";
                                title: string;
                                options: {
                                    a: string;
                                    b: string;
                                    c: string;
                                };
                            }[];
                        };
                        speaking_prompt: string;
                        session: {
                            version: number;
                            evidence_revision: number;
                            listening_answers: {
                                /** @enum {string} */
                                purpose?: "a" | "b" | "c";
                                /** @enum {string} */
                                category?: "a" | "b" | "c";
                                /** @enum {string} */
                                time?: "a" | "b" | "c";
                                /** @enum {string} */
                                preparation?: "a" | "b" | "c";
                            };
                            listening_result: {
                                gist: number;
                                details: number;
                            } | null;
                            consent: boolean;
                            consent_matches_mode: boolean;
                            /** @enum {string} */
                            speaking_status: "not_started" | "queued" | "grading" | "scored" | "insufficient" | "failed";
                            speaking_result: {
                                /** @enum {string} */
                                source: "ai" | "fixture";
                                /** @enum {string} */
                                rubric_version: "quick-speaking-v1";
                                criteria: {
                                    /** @enum {string} */
                                    task: "observed" | "needs_practice" | "insufficient";
                                    /** @enum {string} */
                                    organization: "observed" | "needs_practice" | "insufficient";
                                    /** @enum {string} */
                                    intelligibility: "observed" | "needs_practice" | "insufficient";
                                };
                            } | null;
                            can_upload: boolean;
                        } | null;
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
    FirstConversationAssessmentController_update: {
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
                    action: "start";
                } | {
                    /** @enum {string} */
                    action: "save_listening";
                    version: number;
                    answers: {
                        /** @enum {string} */
                        purpose?: "a" | "b" | "c";
                        /** @enum {string} */
                        category?: "a" | "b" | "c";
                        /** @enum {string} */
                        time?: "a" | "b" | "c";
                        /** @enum {string} */
                        preparation?: "a" | "b" | "c";
                    };
                } | {
                    /** @enum {string} */
                    action: "submit_listening";
                    version: number;
                    answers: {
                        /** @enum {string} */
                        purpose: "a" | "b" | "c";
                        /** @enum {string} */
                        category: "a" | "b" | "c";
                        /** @enum {string} */
                        time: "a" | "b" | "c";
                        /** @enum {string} */
                        preparation: "a" | "b" | "c";
                    };
                } | {
                    /** @enum {string} */
                    action: "set_consent";
                    version: number;
                    /** @enum {boolean} */
                    allowed: true;
                    /** @enum {string} */
                    mode: "live" | "fixture";
                } | {
                    /** @enum {string} */
                    action: "revoke_consent";
                };
            };
        };
        responses: {
            /** @description Assessment progress updated */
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
    FirstConversationAssessmentController_upload: {
        parameters: {
            query: {
                version: number;
            };
            header: {
                "Idempotency-Key": string;
                "X-CSRF-Token": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /** Format: binary */
                    audio: string;
                };
            };
        };
        responses: {
            /** @description Speaking sample queued */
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
    DashboardController_overview: {
        parameters: {
            query: {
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
                        /** Format: date-time */
                        as_of: string;
                        /** Format: date */
                        today: string;
                        /** Format: date */
                        from: string;
                        /** Format: date */
                        to: string;
                        /** Format: date-time */
                        from_instant: string;
                        /** Format: date-time */
                        to_exclusive: string;
                        counts: {
                            active_students: number;
                            active_teachers: number;
                            active_enrollments: number;
                            active_courses: number;
                        };
                        receipts: {
                            amount_vnd: number;
                            count: number;
                        };
                        refunds: {
                            amount_vnd: number;
                            count: number;
                        };
                        previous_period: {
                            /** Format: date */
                            from: string;
                            /** Format: date */
                            to: string;
                            receipts: {
                                amount_vnd: number;
                                count: number;
                            };
                            refunds: {
                                amount_vnd: number;
                                count: number;
                            };
                        };
                        lessons_summary: {
                            completed: number;
                            scheduled: number;
                            no_show: number;
                            cancelled: number;
                        };
                        series: {
                            /** Format: date */
                            date: string;
                            receipts_vnd: number;
                            refunds_vnd: number;
                            lessons_completed: number;
                            lessons_scheduled: number;
                            lessons_no_show: number;
                        }[];
                        bank_exceptions: number;
                        pending_refunds: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                student_name: string;
                                amount_vnd: number;
                                /** @enum {string} */
                                status: "pending" | "approved" | "reconciliation_required";
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        };
                        lessons_today: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                student_name: string;
                                teacher_name: string;
                                /** Format: date-time */
                                starts_at: string;
                                /** Format: date-time */
                                ends_at: string;
                                /** @enum {string} */
                                status: "scheduled" | "completed" | "no_show" | "teacher_no_show";
                            }[];
                        };
                        pending_payments: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                student_name: string;
                                amount_vnd: number;
                                /** Format: date-time */
                                created_at: string;
                            }[];
                        };
                        admissions: {
                            pending: number;
                            needs_information: number;
                        };
                        overdue_lessons: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                id: string;
                                /** Format: uuid */
                                enrollment_id: string;
                                student_name: string;
                                teacher_name: string;
                                /** Format: date-time */
                                starts_at: string;
                                /** Format: date-time */
                                ends_at: string;
                                /** @enum {string} */
                                status: "scheduled" | "completed" | "no_show" | "teacher_no_show";
                            }[];
                        };
                        low_credits: {
                            count: number;
                            items: {
                                /** Format: uuid */
                                enrollment_id: string;
                                student_name: string;
                                course_title: string;
                                available: number;
                                reserved: number;
                            }[];
                        };
                        visible_sections?: {
                            billing: boolean;
                            scheduling: boolean;
                            admissions: boolean;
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
}
