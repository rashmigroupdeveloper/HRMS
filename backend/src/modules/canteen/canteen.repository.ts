import { zonedInstant } from '#shared/utils/time'
import { scopeWhere, type DataScope } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'
const person = {
    select: {
        id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true
    }
} as const
const policySelect = {
    id: true, companyId: true, departmentId: true, version: true, effectiveFrom: true, isEnabled: true, mode: true, discountPercent: true, deductionComponentId: true, authorisationReference: true, company: {
        select: {
            code: true, name: true
        }
    }, department: {
        select: {
            name: true
        }
    }, deductionComponent: {
        select: {
            id: true, code: true, name: true, kind: true, enteredMonthly: true, statutoryRole: true, loanRole: true, settlementRole: true, isActive: true
        }
    }
} satisfies Prisma.CanteenPolicySelect
const chargeSelect = {
    id: true, revision: true, policyId: true, basisAmount: true, amount: true, currency: true, releasedAt: true, releasedById: true, voidedAt: true, voidReason: true, payrollRunEmployeeId: true, policy: {
        select: policySelect
    }, payrollMember: {
        select: {
            payrollRunId: true, run: {
                select: {
                    status: true, payMonth: true
                }
            }
        }
    }
} satisfies Prisma.CanteenChargeSelect
const bookingSelect = {
    id: true, importId: true, sourceRowNumber: true, sourceKey: true, fingerprint: true, employeeId: true, companyId: true, plantId: true, departmentId: true, consumedAt: true, foodType: true, quantity: true, actualUnitPrice: true, actualTotal: true, itemUnitPrice: true, itemTotal: true, deviceName: true, deviceCode: true, transactionLocation: true, duplicateReason: true, actualUnitPriceOverride: true, correctionReason: true, correctedAt: true, correctedById: true, updatedAt: true, employee: person, company: {
        select: {
            code: true, name: true
        }
    }, department: {
        select: {
            name: true
        }
    }, charges: {
        where: {
            voidedAt: null
        }, select: chargeSelect, orderBy: {
            revision: 'desc' as const
        }, take: 1
    }
} satisfies Prisma.CanteenBookingSelect
export type Booking = Prisma.CanteenBookingGetPayload<{
    select: typeof bookingSelect
}>
export type Policy = Prisma.CanteenPolicyGetPayload<{
    select: typeof policySelect
}>
export function lock(db: DbClient) {
    return db.$queryRaw `SELECT pg_advisory_xact_lock(hashtext('canteen-financial-sources'))::text`
}
// data access: internal dated policy resolution for a scoped booking or validated whole-company policy configuration, never a people read.
export function allPolicies(db: DbClient = prisma) {
    return db.canteenPolicy.findMany({
        select: policySelect, orderBy: [{
                effectiveFrom: 'desc'
            }, {
                version: 'desc'
            }]
    })
}
export function createPolicy(data: Omit<Prisma.CanteenPolicyUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient) {
    return db.canteenPolicy.create({
        data: {
            ...data, ...createdBy(actorId)
        }, select: policySelect
    })
}
// data access: only fingerprints/source keys present in the caller-supplied file; used for duplicate decisions after per-row authorization, not returned as other staff records.
export async function fingerprints(values: string[], db: DbClient = prisma) {
    const found: {
        sourceKey: string
        fingerprint: string
    }[] = []
    for (let i = 0; i < values.length; i += 2000)
        found.push(...await db.canteenBooking.findMany({
            where: {
                fingerprint: {
                    in: values.slice(i, i + 2000)
                }
            }, select: {
                sourceKey: true, fingerprint: true
            }
        }))
    return found
}
export function createImport(data: Omit<Prisma.CanteenImportUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient) {
    return db.canteenImport.create({
        data: {
            ...data, ...createdBy(actorId)
        }, select: {
            id: true
        }
    })
}
export async function createBookings(data: Omit<Prisma.CanteenBookingCreateManyInput, 'createdById' | 'updatedById'>[], actorId: ActorId, db: DbClient) {
    let n = 0
    for (let i = 0; i < data.length; i += 500)
        n += (await db.canteenBooking.createMany({
            data: data.slice(i, i + 500).map(r => ({
                ...r, ...createdBy(actorId)
            }))
        })).count
    return n
}
export function list(scope: DataScope, filter: {
    from: Date
    to: Date
    companyId?: number | undefined
    departmentId?: number | undefined
    search?: string | undefined
}, db: DbClient = prisma) {
    return db.canteenBooking.findMany({
        where: {
            AND: [scopeWhere(scope), {
                    consumedAt: {
                        gte: zonedInstant(filter.from, 0, 'Asia/Kolkata'), lt: zonedInstant(filter.to, 1440, 'Asia/Kolkata')
                    }
                }, ...(filter.companyId ? [{
                        companyId: filter.companyId
                    }] : []), ...(filter.departmentId ? [{
                        departmentId: filter.departmentId
                    }] : []), ...(filter.search ? [{
                        employee: {
                            OR: [{
                                    employeeCode: {
                                        contains: filter.search, mode: 'insensitive' as const
                                    }
                                }, {
                                    firstName: {
                                        contains: filter.search, mode: 'insensitive' as const
                                    }
                                }, {
                                    lastName: {
                                        contains: filter.search, mode: 'insensitive' as const
                                    }
                                }]
                        }
                    }] : [])]
        }, select: bookingSelect, orderBy: [{
                consumedAt: 'desc'
            }, {
                id: 'desc'
            }], take: 50001
    })
}
export function selected(ids: number[], scope: DataScope, db: DbClient = prisma) {
    return db.canteenBooking.findMany({
        where: {
            AND: [{
                    id: {
                        in: ids
                    }
                }, scopeWhere(scope)]
        }, select: bookingSelect, orderBy: {
            id: 'asc'
        }
    })
}
export function find(id: number, scope: DataScope, db: DbClient = prisma) {
    return db.canteenBooking.findFirst({
        where: {
            AND: [{
                    id
                }, scopeWhere(scope)]
        }, select: bookingSelect
    })
}
export function correct(id: number, data: {
    actualUnitPriceOverride: number
    correctionReason: string
    correctedAt: Date
    correctedById: number
}, actorId: ActorId, db: DbClient) {
    return db.canteenBooking.update({
        where: {
            id
        }, data: {
            ...data, ...updatedBy(actorId)
        }, select: {
            id: true
        }
    })
}
export async function nextRevision(bookingId: number, db: DbClient) {
    return ((await db.canteenCharge.aggregate({
        where: {
            bookingId
        }, _max: {
            revision: true
        }
    }))._max.revision ?? 0) + 1
}
export function createCharge(data: Omit<Prisma.CanteenChargeUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient) {
    return db.canteenCharge.create({
        data: {
            ...data, ...createdBy(actorId)
        }, select: chargeSelect
    })
}
export function voidCharge(id: number, reason: string, actorId: ActorId, db: DbClient) {
    return db.canteenCharge.update({
        where: {
            id
        }, data: {
            voidedAt: new Date(), voidedById: actorId, voidReason: reason, payrollRunEmployeeId: null, ...updatedBy(actorId)
        }, select: {
            id: true
        }
    })
}
// data access: explicitly authorized whole-company payroll members; only released, unvoided sources billed to that employer.
export function payables(companyId: number, employeeIds: number[], memberIds: number[], until: Date, db: DbClient) {
    return db.canteenCharge.findMany({
        where: {
            voidedAt: null, booking: {
                companyId, employeeId: {
                    in: employeeIds
                }, consumedAt: {
                    lt: zonedInstant(until, 1440, 'Asia/Kolkata')
                }
            }, OR: [{
                    payrollRunEmployeeId: null
                }, {
                    payrollRunEmployeeId: {
                        in: memberIds
                    }
                }]
        }, select: {
            id: true, amount: true, currency: true, booking: {
                select: {
                    employeeId: true
                }
            }, policy: {
                select: {
                    deductionComponentId: true
                }
            }
        }
    })
}
export async function reserve(id: number, memberId: number, actorId: ActorId, db: DbClient) {
    return (await db.canteenCharge.updateMany({
        where: {
            id, voidedAt: null, OR: [{
                    payrollRunEmployeeId: null
                }, {
                    payrollRunEmployeeId: memberId
                }]
        }, data: {
            payrollRunEmployeeId: memberId, ...updatedBy(actorId)
        }
    })).count === 1
}
// data access: members of one draft run the payroll service found with whole-company Payroll scope
export async function release(memberIds: number[], actorId: ActorId, db: DbClient) {
    await db.canteenCharge.updateMany({ where: { payrollRunEmployeeId: { in: memberIds } }, data: { payrollRunEmployeeId: null, ...updatedBy(actorId) } })
}
// data access: one authorized payroll company's members; identifies unresolved source rows without exposing amounts in warnings.
export function pending(companyId: number, employeeIds: number[], until: Date, db: DbClient = prisma) {
    return db.canteenBooking.findMany({
        where: {
            companyId, employeeId: {
                in: employeeIds
            }, consumedAt: {
                lt: zonedInstant(until, 1440, 'Asia/Kolkata')
            }, charges: {
                none: {
                    voidedAt: null
                }
            }
        }, distinct: ['employeeId'], select: {
            employeeId: true
        }
    })
}
// data access: explicitly authorized transferring employee; source-company unreleased or not-yet-finalized charges must not become orphaned.
export function transferPending(employeeId: number, companyId: number, db: DbClient) {
    return db.canteenBooking.count({
        where: {
            employeeId, companyId, OR: [{
                    charges: {
                        none: {
                            voidedAt: null
                        }
                    }
                }, {
                    charges: {
                        some: {
                            voidedAt: null, amount: {
                                gt: 0
                            }, OR: [{
                                    payrollRunEmployeeId: null
                                }, {
                                    payrollMember: {
                                        run: {
                                            status: {
                                                not: 'FINALISED'
                                            }
                                        }
                                    }
                                }]
                        }
                    }
                }]
        }
    })
}
// data access: own retained upload metadata, or group-wide Canteen View checked by the service; no employee rows.
export function importHistory(actorId: number | null, db: DbClient = prisma) {
    return db.canteenImport.findMany({
        where: actorId === null ? {} : {
            createdById: actorId
        }, orderBy: {
            id: 'desc'
        }, take: 50, select: {
            id: true, fileName: true, fromDate: true, toDate: true, addedCount: true, skippedCount: true, duplicateCount: true, createdAt: true
        }
    })
}
export function findImport(id: number, db: DbClient = prisma) {
    return db.canteenImport.findUnique({
        where: {
            id
        }, select: {
            fileName: true, fileStorageKey: true
        }
    })
}
// data access: people the payroll service chose within its own scope (paid outside HRMS, 2026-12-31) - who has meals not charged
// yet, or a charge no approved pay run took; ids only, no amounts
export function notDeducted(employeeIds: number[], db: DbClient = prisma) {
    return db.canteenBooking.findMany({
        where: {
            employeeId: { in: employeeIds },
            OR: [
                { charges: { none: { voidedAt: null } } },
                { charges: { some: { voidedAt: null, amount: { gt: 0 }, OR: [{ payrollRunEmployeeId: null }, { payrollMember: { run: { status: { not: 'FINALISED' } } } }] } } },
            ],
        }, distinct: ['employeeId'], select: { employeeId: true },
    })
}
