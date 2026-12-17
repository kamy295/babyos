import { useState } from "react";
import type { FamilyEvent } from "../../types/notes";
import { isValidOptionalHttpUrl } from "../../utils/mediaUrl";

type EventCardProps = {
  event: FamilyEvent;
  onDelete: (eventId: string) => void;
  onEdit: (event: FamilyEvent) => void;
  isDeleting: boolean;
};

function formatEventDate(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month! - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function EventCard({ event, onDelete, onEdit, isDeleting }: EventCardProps) {
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  const eventDate = formatEventDate(event.eventDate);
  const eventTime = event.startTime ? event.startTime.slice(0, 5) : null;
  const endTime = event.endTime ? event.endTime.slice(0, 5) : null;

  const handleDelete = () => {
    onDelete(event.id);
    setIsConfirmingDelete(false);
  };

  return (
    <article className="note-card">
      <div>
        <p>{event.content}</p>

        <span>
          {event.category}
          {eventDate && ` · ${eventDate}`}
        </span>

        {eventTime && (
          <span>
            {" "}
            · {eventTime}
            {endTime ? ` – ${endTime}` : ""}
          </span>
        )}

        {event.durationMinutes !== null && (
          <span> · {event.durationMinutes} minutes</span>
        )}

        {event.mediaUrl?.trim() && isValidOptionalHttpUrl(event.mediaUrl) && (
          <a
            className="event-media-link"
            href={event.mediaUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open memories
          </a>
        )}
      </div>

      <div className="event-card-actions">
        {isConfirmingDelete ? (
          <>
            <span>Delete this event?</span>

            <button
              className="action-button delete-button"
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting..." : "Confirm"}
            </button>
            <button
              type="button"
              className="action-button"
              onClick={() => setIsConfirmingDelete(false)}
              disabled={isDeleting}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            {!event.isTrackerSession && (
              <button
                type="button"
                className="action-button"
                onClick={() => onEdit(event)}
              >
                Edit
              </button>
            )}

            <button
              className="delete-button"
              type="button"
              onClick={() => setIsConfirmingDelete(true)}
              disabled={isDeleting}
            >
              Delete
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export default EventCard;
