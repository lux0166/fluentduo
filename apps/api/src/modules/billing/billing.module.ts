import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingRepository } from './billing.repository';
import { BillingService } from './billing.service';
import { BillingWorkerService } from './billing-worker.service';
import { CreditExpiryWorkerService } from './credit-expiry-worker.service';
import { CreditTransfersService } from './credit-transfers.service';
import { GatewayAdapterRegistry } from './gateways/payment-gateway.adapter';
import { InvoicesService } from './invoices.service';
import { PaymentOrdersController } from './payment-orders.controller';
import { PaymentOrdersRepository } from './payment-orders.repository';
import { PaymentOrdersService } from './payment-orders.service';
import { PayrollController } from './payroll.controller';
import { PayrollRepository } from './payroll.repository';
import { PayrollService } from './payroll.service';
import { RefundsController } from './refunds.controller';
import { RefundsRepository } from './refunds.repository';
import { RefundsService } from './refunds.service';
import { VouchersController } from './vouchers.controller';
import { VouchersService } from './vouchers.service';
import { WebhookReconciliationController } from './webhook-reconciliation.controller';
import { WebhookReconciliationRepository } from './webhook-reconciliation.repository';
import { WebhookReconciliationService } from './webhook-reconciliation.service';

export const BILLING_CONTROLLERS = [
  BillingController,
  PaymentOrdersController,
  WebhookReconciliationController,
  RefundsController,
  PayrollController,
  VouchersController,
];

export const BILLING_PROVIDERS = [
  BillingService,
  BillingRepository,
  PaymentOrdersService,
  PaymentOrdersRepository,
  WebhookReconciliationService,
  WebhookReconciliationRepository,
  BillingWorkerService,
  RefundsService,
  RefundsRepository,
  PayrollService,
  PayrollRepository,
  VouchersService,
  GatewayAdapterRegistry,
  InvoicesService,
  CreditTransfersService,
  CreditExpiryWorkerService,
];

@Module({
  controllers: BILLING_CONTROLLERS,
  providers: BILLING_PROVIDERS,
  exports: [
    BillingService,
    PaymentOrdersService,
    WebhookReconciliationService,
    BillingWorkerService,
    RefundsService,
    PayrollService,
    VouchersService,
    GatewayAdapterRegistry,
    InvoicesService,
    CreditTransfersService,
    CreditExpiryWorkerService,
  ],
})
export class BillingModule {}
