import os

from django.core.management.base import BaseCommand
from django.db import transaction

from erp.models import Role, User
from erp.services.setup import ensure_base


class Command(BaseCommand):
    help = "Create the chart of accounts, locations and categories. Creates the first owner from OWNER_USERNAME/OWNER_PASSWORD if set."

    def handle(self, *args, **opts):
        with transaction.atomic():
            ensure_base()
            username, password = os.environ.get("OWNER_USERNAME"), os.environ.get("OWNER_PASSWORD")
            if username and password and not User.objects.filter(username=username).exists():
                User.objects.create_user(username=username, password=password, role=Role.OWNER, is_staff=True, is_superuser=True,
                                         first_name=os.environ.get("OWNER_NAME", "Owner"))
                self.stdout.write(self.style.SUCCESS(f"Owner account '{username}' created."))
        self.stdout.write(self.style.SUCCESS("Base setup complete."))
