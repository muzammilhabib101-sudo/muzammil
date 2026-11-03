import { Icon } from "@/components/ui/Icon";
import { withBasePath } from "@/lib/utils";
import styles from "../Chat.module.css";
import { Pending, type ToolPart } from "./shared";

/** `showProjects`: swipeable project cards with screenshot, tags, live link and case study. */
export function ProjectsCard({ part }: { part: ToolPart<"showProjects"> }) {
  if (part.state === "output-error") return null;
  if (part.state !== "output-available") return <Pending label="Finding projects…" />;

  return (
    <ul className={styles.projects} aria-label="Projects">
      {part.output.projects.map((project) => (
        <li key={project.title} className={styles.project}>
          {project.image ? (
            // Plain <img>: images are unoptimized in this project and this keeps the chat bundle small.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={styles.projectImage}
              src={withBasePath(project.image as `/${string}`)}
              alt={`Screenshot of ${project.title}`}
              loading="lazy"
            />
          ) : (
            <div className={styles.projectArt} aria-hidden="true">
              <Icon name="network" size={30} />
            </div>
          )}
          <div className={styles.projectBody}>
            <p className={styles.cardTitle}>{project.title}</p>
            <p className={styles.projectText}>{project.description}</p>
            <ul className={styles.projectTags}>
              {project.tags.map((tag) => (
                <li key={tag}>{tag}</li>
              ))}
            </ul>
            {project.caseStudy && (
              <details className={styles.caseStudy}>
                <summary>Case study</summary>
                <p>
                  <strong>Problem.</strong> {project.caseStudy.problem}
                </p>
                <p>
                  <strong>Approach.</strong> {project.caseStudy.approach}
                </p>
                <p>
                  <strong>Outcome.</strong> {project.caseStudy.outcome}
                </p>
              </details>
            )}
            {project.url && (
              <a className={styles.cardLink} href={project.url} target="_blank" rel="noopener noreferrer">
                Live demo
                <Icon name="arrowRight" size={14} />
              </a>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
