# Diseño: PATCH /trips/:trip_id/expenses/:expense_id

**Fecha:** 2026-04-10  
**Estado:** Aprobado  
**Rama objetivo:** `feature/trip-management`

---

## Contexto

El módulo de gastos actualmente permite crear, listar y eliminar gastos, pero no editarlos. Esta spec diseña el endpoint PATCH para editar un gasto existente, incluyendo sus campos escalares y la lista de beneficiarios (splits).

---

## Decisiones de diseño

| Pregunta | Decisión |
|---|---|
| ¿Cómo se actualizan los beneficiarios? | Reemplazo total: el cliente manda la lista completa |
| ¿Qué pasa si amount cambia sin beneficiaries? | Los splits existentes no se tocan |
| ¿Se puede eliminar receipt_url? | Sí, enviando `receipt_url: null` |
| ¿Hard o soft delete de splits anteriores? | Hard-delete dentro de la transacción |

---

## Archivos a crear/modificar

| Archivo | Acción |
|---|---|
| `Backend/src/modules/expenses/dto/update-expense.dto.ts` | Crear |
| `Backend/src/modules/expenses/services/expenses.service.ts` | Añadir método `update` |
| `Backend/src/modules/expenses/controllers/expenses.controller.ts` | Añadir endpoint `@Patch` |

---

## DTO

**`update-expense.dto.ts`**

```typescript
export class UpdateExpenseBeneficiaryDto {
  @IsUUID()
  user_id: string;

  @IsOptional()
  @IsPositive()
  @IsDecimal({ decimal_digits: '0,2' })
  amount_owed?: number;
}

export class UpdateExpenseDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsPositive()
  @IsDecimal({ decimal_digits: '0,2' })
  amount?: number;

  @IsOptional()
  @IsInt()
  category_id?: number;

  @IsOptional()
  @IsDateString()
  expense_date?: string;

  @IsOptional()
  @ValidateIf(o => o.receipt_url !== null)
  @IsUrl()
  receipt_url?: string | null;
  // null explícito = borrar el campo; undefined (no enviado) = no tocar

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateExpenseBeneficiaryDto)
  @ArrayMinSize(1)
  beneficiaries?: UpdateExpenseBeneficiaryDto[];
}
```

---

## Flujo de autorización y validaciones

Ejecutado en este orden estricto en `ExpensesService.update()`:

1. **Participante del trip** → `ForbiddenException` si el usuario no es participante
2. **Existencia del gasto** → `NotFoundException` si no existe o está soft-deleted
3. **Pertenencia al trip** → `NotFoundException` (no revelar que el gasto existe en otro trip)
4. **Autorización de edición**: `expense.payerId === user_id` OR `participant.role === CREATOR` → `ForbiddenException` si ninguna se cumple
5. **Trip ACTIVE** → `BadRequestException("No se puede editar un gasto en un viaje cerrado")`
6. **Si `dto.category_id` presente** → `NotFoundException` si la categoría no existe o no está activa
7. **Si `dto.beneficiaries` presente** → `BadRequestException` con IDs inválidos si algún beneficiario no es participante del trip

---

## Lógica del servicio

**Firma:**
```typescript
async update(
  trip_id: string,
  expense_id: string,
  user_id: string,
  dto: UpdateExpenseDto,
): Promise<ExpenseResponseDto>
```

**Dentro de una única transacción TypeORM:**

```
1. Aplicar campos escalares presentes en dto:
   title, amount, category_id, expense_date, receipt_url
   → Solo los que no son undefined
   → receipt_url acepta null explícito (limpia el campo)

2. Si dto.beneficiaries !== undefined:
   a. Hard-delete de todos los ExpenseSplit existentes del gasto
   b. Calcular distribución:
      - Si todos traen amount_owed → usar esos valores directamente
      - Si alguno no trae amount_owed → fair share = expense.amount / count(beneficiaries)
        (mismo algoritmo que ExpensesService.create)
   c. Insertar nuevos ExpenseSplit

3. Guardar el expense actualizado (entityManager.save)
4. Retornar resultado via findOneById (mismo mapper que GET individual)
```

**Reutilización:** El cálculo de fair-share y la verificación de participantes ya existen en `create` — extraer a métodos privados si aún no lo están, o llamarlos directamente.

---

## Controlador

**Endpoint:** `PATCH /api/trips/:trip_id/expenses/:expense_id`

```typescript
@Patch(':expense_id')
@UseGuards(JwtAuthGuard)
async update(
  @Param('trip_id', ParseUUIDPipe) trip_id: string,
  @Param('expense_id', ParseUUIDPipe) expense_id: string,
  @Request() req,
  @Body() dto: UpdateExpenseDto,
): Promise<ExpenseResponseDto> {
  return this.expensesService.update(trip_id, expense_id, req.user.id, dto);
}
```

Decoradores Swagger requeridos: `@ApiOperation`, `@ApiResponse(200)`, `@ApiResponse(400)`, `@ApiResponse(403)`, `@ApiResponse(404)`.

---

## Respuesta

**200 OK** — Mismo shape que `GET /trips/:trip_id/expenses/:expense_id`:

```json
{
  "id": "uuid",
  "trip_id": "uuid",
  "payer_id": "uuid",
  "category_id": 1,
  "category_name": "Transporte",
  "title": "Vuelo Bogotá-Cartagena",
  "amount": "150000.00",
  "receipt_url": null,
  "expense_date": "2026-04-10",
  "beneficiaries": [
    { "user_id": "uuid", "amount_owed": "75000.00" },
    { "user_id": "uuid", "amount_owed": "75000.00" }
  ],
  "createdAt": "...",
  "updatedAt": "..."
}
```

**Códigos de error:**

| Código | Cuándo |
|--------|--------|
| `400` | DTO inválido, trip cerrado, beneficiario no es participante del trip |
| `401` | Sin token JWT |
| `403` | No es el payer ni el CREATOR del trip |
| `404` | Expense no existe, `category_id` no existe o inactivo |

---

## Verificación

1. **Tests unitarios** (`expenses.service.spec.ts`):
   - Edición exitosa de campos escalares sin beneficiarios
   - Edición exitosa con reemplazo de beneficiarios (verificar hard-delete + insert)
   - `receipt_url: null` limpia el campo
   - `ForbiddenException` para usuario que no es payer ni CREATOR
   - `BadRequestException` para trip cerrado
   - `NotFoundException` para gasto inexistente
   - `BadRequestException` para beneficiario no participante

2. **Test E2E / manual con Swagger** (`http://localhost:3000/api/docs`):
   - PATCH con payload parcial (solo `title`)
   - PATCH con `amount` nuevo sin `beneficiaries` → splits no cambian
   - PATCH con `beneficiaries` nuevos → splits reemplazados, suman al amount actual
   - PATCH con `receipt_url: null` → campo queda null en BD
   - PATCH desde usuario no autorizado → 403
