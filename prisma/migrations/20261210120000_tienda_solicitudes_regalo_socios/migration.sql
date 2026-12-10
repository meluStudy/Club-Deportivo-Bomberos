-- CreateEnum
CREATE TYPE "OrderItemStatus" AS ENUM ('LISTA', 'SOLICITADA', 'ACEPTADA', 'PEDIDA', 'RECHAZADA', 'ENTREGADA');

-- CreateEnum
CREATE TYPE "SupplierOrderStatus" AS ENUM ('PEDIDO', 'RECIBIDO');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('VENTA', 'ENTRADA_PEDIDO', 'REGALO', 'REGALO_ANUAL', 'REGALO_NO_RECOGIDO', 'CAMBIO_TALLA', 'AJUSTE');

-- CreateEnum
CREATE TYPE "SizeChangeStatus" AS ENUM ('PENDIENTE', 'APROBADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "GiftStatus" AS ENUM ('SIN_TALLA', 'PENDIENTE', 'PEDIDO', 'LISTO', 'ENTREGADO', 'CADUCADO');

-- DropIndex
DROP INDEX "Membership_memberNumber_key";

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "markedById" TEXT,
ADD COLUMN     "paymentMethod" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "feeCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "deliveredById" TEXT,
ADD COLUMN     "readyAt" TIMESTAMP(3),
ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rejectReason" TEXT,
ADD COLUMN     "status" "OrderItemStatus" NOT NULL DEFAULT 'LISTA',
ADD COLUMN     "supplierOrderId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "feeCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paymentIntentId" TEXT,
ADD COLUMN     "refundedCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "allowRequests" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "shopManager" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "stripeCustomerId" TEXT,
ADD COLUMN     "stripeSubscriptionId" TEXT;

-- CreateTable
CREATE TABLE "SupplierOrder" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "supplier" TEXT,
    "notes" TEXT,
    "status" "SupplierOrderStatus" NOT NULL DEFAULT 'PEDIDO',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3),

    CONSTRAINT "SupplierOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierOrderLine" (
    "id" TEXT NOT NULL,
    "supplierOrderId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "forCustomers" INTEGER NOT NULL DEFAULT 0,
    "forGifts" INTEGER NOT NULL DEFAULT 0,
    "extra" INTEGER NOT NULL DEFAULT 0,
    "extraReceived" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SupplierOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "note" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SizeChangeRequest" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT,
    "giftAssignmentId" TEXT,
    "fromVariantId" TEXT NOT NULL,
    "toVariantId" TEXT NOT NULL,
    "status" "SizeChangeStatus" NOT NULL DEFAULT 'PENDIENTE',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SizeChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PickupSlot" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PickupSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftCampaign" (
    "id" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "productId" TEXT NOT NULL,
    "sizeDeadline" TIMESTAMP(3),
    "pickupDeadline" TIMESTAMP(3) NOT NULL,
    "lateJoinDays" INTEGER NOT NULL DEFAULT 60,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftAssignment" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "variantId" TEXT,
    "status" "GiftStatus" NOT NULL DEFAULT 'SIN_TALLA',
    "deadline" TIMESTAMP(3) NOT NULL,
    "supplierOrderId" TEXT,
    "readyAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "deliveredById" TEXT,
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "lastReminderAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GiftAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOrder_number_key" ON "SupplierOrder"("number");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierOrderLine_supplierOrderId_variantId_key" ON "SupplierOrderLine"("supplierOrderId", "variantId");

-- CreateIndex
CREATE INDEX "StockMovement_variantId_createdAt_idx" ON "StockMovement"("variantId", "createdAt");

-- CreateIndex
CREATE INDEX "SizeChangeRequest_status_idx" ON "SizeChangeRequest"("status");

-- CreateIndex
CREATE INDEX "PickupSlot_date_idx" ON "PickupSlot"("date");

-- CreateIndex
CREATE UNIQUE INDEX "GiftCampaign_season_key" ON "GiftCampaign"("season");

-- CreateIndex
CREATE INDEX "GiftAssignment_status_idx" ON "GiftAssignment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "GiftAssignment_campaignId_userId_key" ON "GiftAssignment"("campaignId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_season_memberNumber_key" ON "Membership"("season", "memberNumber");

-- CreateIndex
CREATE INDEX "OrderItem_status_idx" ON "OrderItem"("status");

-- CreateIndex
CREATE UNIQUE INDEX "User_stripeCustomerId_key" ON "User"("stripeCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "User_stripeSubscriptionId_key" ON "User"("stripeSubscriptionId");

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_supplierOrderId_fkey" FOREIGN KEY ("supplierOrderId") REFERENCES "SupplierOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierOrderLine" ADD CONSTRAINT "SupplierOrderLine_supplierOrderId_fkey" FOREIGN KEY ("supplierOrderId") REFERENCES "SupplierOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierOrderLine" ADD CONSTRAINT "SupplierOrderLine_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SizeChangeRequest" ADD CONSTRAINT "SizeChangeRequest_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SizeChangeRequest" ADD CONSTRAINT "SizeChangeRequest_giftAssignmentId_fkey" FOREIGN KEY ("giftAssignmentId") REFERENCES "GiftAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftCampaign" ADD CONSTRAINT "GiftCampaign_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftAssignment" ADD CONSTRAINT "GiftAssignment_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "GiftCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftAssignment" ADD CONSTRAINT "GiftAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftAssignment" ADD CONSTRAINT "GiftAssignment_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftAssignment" ADD CONSTRAINT "GiftAssignment_supplierOrderId_fkey" FOREIGN KEY ("supplierOrderId") REFERENCES "SupplierOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "User" ADD COLUMN     "invitePending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "invitedAt" TIMESTAMP(3);

