FROM python:3.14-alpine

# We copy just the requirements.txt first to leverage Docker cache
COPY ./requirements.txt /app/requirements.txt

WORKDIR /app

RUN pip install -r requirements.txt

COPY . /app

# The app needs no root rights.
RUN adduser -D candyland
USER candyland

EXPOSE 5000

# gunicorn serves the app in the container. The debug server in app.py is for a local run.
CMD [ "gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "app:app" ]