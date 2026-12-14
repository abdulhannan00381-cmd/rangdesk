from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve

urlpatterns = [
    path("api/", include("erp.api.urls")),
    path("django-admin/", admin.site.urls),
    # Only the shop logo lives in media; serving it from Django keeps the LAN setup to two app containers.
    re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}),
]
