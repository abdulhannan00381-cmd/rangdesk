from django.contrib import admin

from . import models as m

for model in (m.User, m.ShopSettings, m.Location, m.Category, m.Brand, m.Product, m.SKU, m.Customer, m.Supplier, m.Account):
    admin.site.register(model)


@admin.register(m.AuditLog)
class AuditAdmin(admin.ModelAdmin):
    list_display = ("created_at", "user", "action", "object_type", "object_id")
    readonly_fields = [f.name for f in m.AuditLog._meta.fields]

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
