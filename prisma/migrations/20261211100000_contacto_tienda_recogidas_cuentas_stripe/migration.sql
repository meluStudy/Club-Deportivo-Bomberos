-- AlterTable
ALTER TABLE "GiftAssignment" ADD COLUMN     "pickedUpBy" TEXT;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "pickedUpBy" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "stripeAccount" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "shopContactNote" TEXT,
ADD COLUMN     "shopContactPhone" TEXT;

