import React, { useEffect, useState } from 'react';
import { OPPORTUNITIES_UK, OPPORTUNITIES_EN, PROJECTS_UK, PROJECTS_EN } from '../constants';
import { ArrowLeft, ArrowRight, Clock } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { query, collection, getDocs } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { JobVacancyContent, Opportunity, Project } from '../types';
import { ApplicationModal } from './ApplicationModal';
import { Modal } from './ui/Modal';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { preloadImageUrls } from '../lib/preload';
import { EmptyState, CardSkeleton } from './ui/SectionSkeleton';
import { formatDisplayDate } from '../lib/dateDisplay';
import { openExternal } from '../lib/openExternal';
import { trackOpportunityApply } from '../services/analytics';
import { useSiteSettings } from '../context/SiteSettingsContext';
import { DEFAULT_SITE_SETTINGS } from '../lib/siteSettingsDefaults';
import { OptimizedImage } from './ui/OptimizedImage';

/** Prefer on-site ApplicationModal; Google Form only if set and not the join Form. */
const shouldOpenExternalForm = (opp: Opportunity, joinFormUrl: string) => {
  const link = (opp.googleFormLink || '').trim();
  if (!link) return false;
  if (opp.hasRegistration === false) return false;
  const defaultJoin = DEFAULT_SITE_SETTINGS.links.participantJoinForm;
  if (
    link === joinFormUrl ||
    link === defaultJoin ||
    link.includes('UKqw2hm1vRissead6') ||
    link.includes('1FAIpQLSfDE3b0ssxN7aS-wJdNhOeUXP8b1wovn3rDUujiN4tx7Tb9ww')
  ) {
    return false;
  }
  return true;
};

interface OpportunitiesSectionProps {
  onlyModal?: boolean;
}

export const OpportunitiesSection: React.FC<OpportunitiesSectionProps> = ({
  onlyModal = false,
}) => {
  const { language, t } = useLanguage();
  const { settings } = useSiteSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams<{ id: string }>();
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedOpportunity, setSelectedOpportunity] = useState<Opportunity | null>(null);
  const [applyOpp, setApplyOpp] = useState<Opportunity | null>(null);

  const isJob = (opp: Opportunity | null | undefined) => opp?.type === 'Job';

  const sortOpportunities = (list: Opportunity[]) =>
    [...list].sort((a, b) => {
      const aJob = a.type === 'Job' ? 0 : 1;
      const bJob = b.type === 'Job' ? 0 : 1;
      if (aJob !== bJob) return aJob - bJob;
      return 0;
    });

  useEffect(() => {
    if (id && opportunities.length > 0) {
      const opp = opportunities.find((o) => o.id === id) || null;
      if (isJob(opp)) {
        setSelectedOpportunity(opp);
        setApplyOpp(null);
      } else {
        // Не-вакансії: одразу форма, без сторінки опису
        setSelectedOpportunity(null);
        setApplyOpp(opp);
      }
    } else if (!id) {
      setSelectedOpportunity(null);
      setApplyOpp(null);
    }
  }, [id, opportunities]);

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'Volunteering':
        return t('opportunities.types.volunteering');
      case 'Education':
        return t('opportunities.types.education');
      case 'Event':
        return t('opportunities.types.event');
      case 'Job':
        return t('opportunities.types.job');
      default:
        return type;
    }
  };

  const convertProjectToOpp = (p: Project): Opportunity => {
    const title = language === 'uk' ? p.title : p.titleEn || p.title;
    const desc = language === 'uk' ? p.description : p.descriptionEn || p.description;

    return {
      id: p.id,
      title,
      description: desc,
      deadline: p.deadline!,
      type: 'Event',
      link: '',
      image: p.image,
      hasRegistration: p.hasRegistration,
      googleFormLink: p.googleFormLink,
      questions: p.questions,
    };
  };

  const loadStaticData = () => {
    const staticOpps = language === 'uk' ? OPPORTUNITIES_UK : OPPORTUNITIES_EN;
    const staticProjs = language === 'uk' ? PROJECTS_UK : PROJECTS_EN;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const activeStaticProjs = staticProjs
      .filter((p) => p.deadline && new Date(p.deadline) >= today)
      .map(convertProjectToOpp);

    return [...staticOpps, ...activeStaticProjs];
  };

  const handleCloseDetail = () => {
    setSelectedOpportunity(null);
    setApplyOpp(null);
    if (location.state?.backgroundLocation) {
      navigate(-1);
    } else if (location.state?.fromHome) {
      navigate('/');
    } else {
      navigate('/opportunities');
    }
  };

  const openJobDetail = (opp: Opportunity) => {
    const onList = location.pathname === '/opportunities' || location.pathname.startsWith('/opportunities/');
    navigate(`/opportunities/${opp.id}`, {
      state: onList
        ? undefined
        : {
            backgroundLocation: location,
            fromHome: location.pathname === '/',
          },
    });
  };

  const handleApply = (opp: Opportunity, source: 'list' | 'detail' | 'detail_modal' | 'modal' = 'list') => {
    trackOpportunityApply(source);
    if (shouldOpenExternalForm(opp, settings.links.participantJoinForm)) {
      openExternal(opp.googleFormLink!);
      return;
    }
    setApplyOpp(opp);
  };

  const handleCardActivate = (opp: Opportunity) => {
    if (isJob(opp)) {
      openJobDetail(opp);
      return;
    }
    // Проєкти / навчання / події — одразу відгук
    if (shouldOpenExternalForm(opp, settings.links.participantJoinForm)) {
      trackOpportunityApply('list');
      openExternal(opp.googleFormLink!);
      return;
    }
    navigate(`/opportunities/${opp.id}`, {
      state: {
        backgroundLocation: location,
        fromHome: location.pathname === '/',
      },
    });
  };

  const handleCloseApply = () => {
    setApplyOpp(null);
    if (!isJob(selectedOpportunity) && id) {
      if (location.state?.backgroundLocation) navigate(-1);
      else if (location.state?.fromHome) navigate('/');
      else navigate('/opportunities');
    }
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [oppsSnapshot, projsSnapshot] = await Promise.all([
          getDocs(query(collection(db, 'opportunities'))),
          getDocs(query(collection(db, 'projects'))),
        ]);

        let fetchedOpps: Opportunity[] = oppsSnapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            ...data,
            title: language === 'en' && data.titleEn ? data.titleEn : data.title,
            description:
              language === 'en' && data.descriptionEn ? data.descriptionEn : data.description,
          } as Opportunity;
        });

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const activeProjectsAsOpps: Opportunity[] = projsSnapshot.docs
          .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Project))
          .filter((p) => p.deadline && new Date(p.deadline) >= today)
          .map(convertProjectToOpp);

        if (fetchedOpps.length === 0 && activeProjectsAsOpps.length === 0) {
          setOpportunities(sortOpportunities(loadStaticData()));
        } else {
          const merged = sortOpportunities([...fetchedOpps, ...activeProjectsAsOpps]);
          setOpportunities(merged);
          preloadImageUrls(merged.map((o) => o.image).filter(Boolean) as string[]);
        }
      } catch (error) {
        console.error('Error fetching opportunities:', error);
        setOpportunities(sortOpportunities(loadStaticData()));
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [language]);

  const detailBody = selectedOpportunity ? (
    <div className="flex flex-col bg-white dark:bg-gray-800 transition-colors">
      {selectedOpportunity.image ? (
        <div className="w-full aspect-[2/1] relative overflow-hidden rounded-t-2xl">
          <OptimizedImage
            src={selectedOpportunity.image}
            alt={selectedOpportunity.title}
            className="absolute inset-0 w-full h-full object-cover"
            containerClassName="absolute inset-0 w-full h-full"
          />
          <div className="absolute top-4 left-4 flex flex-wrap gap-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold uppercase shadow-sm bg-white/90 backdrop-blur ${
                selectedOpportunity.type === 'Volunteering'
                  ? 'text-kmmr-green'
                  : selectedOpportunity.type === 'Education'
                    ? 'text-kmmr-blue'
                    : selectedOpportunity.type === 'Job'
                      ? 'text-kmmr-pink'
                      : 'text-kmmr-pink'
              }`}
            >
              {getTypeLabel(selectedOpportunity.type)}
            </span>
          </div>
        </div>
      ) : null}

      <div className="p-6 md:p-8">
        {!selectedOpportunity.image && (
          <span
            className={`inline-block px-3 py-1 rounded-full text-xs font-bold uppercase mb-4 ${
              selectedOpportunity.type === 'Volunteering'
                ? 'bg-kmmr-green/10 text-kmmr-green'
                : selectedOpportunity.type === 'Education'
                  ? 'bg-kmmr-blue/10 text-kmmr-blue dark:text-blue-400 dark:bg-blue-400/10'
                  : 'bg-kmmr-pink/10 text-kmmr-pink'
            }`}
          >
            {getTypeLabel(selectedOpportunity.type)}
          </span>
        )}

        <h3 className="text-3xl font-black text-kmmr-blue dark:text-white mb-3 leading-tight">
          {selectedOpportunity.title}
        </h3>

        <div
          className={`inline-flex items-center gap-2 text-sm font-semibold mb-6 px-3 py-1.5 rounded-lg ${
            selectedOpportunity.deadline
              ? 'text-red-600 bg-red-50 dark:bg-red-900/20 dark:text-red-400'
              : 'text-green-700 bg-green-50 dark:bg-green-900/20 dark:text-green-400'
          }`}
        >
          <Clock size={16} />
          <span>
            {selectedOpportunity.deadline
              ? `${t('opportunities.deadline')}: ${formatDisplayDate(selectedOpportunity.deadline, language)}`
              : t('opportunities.ongoing')}
          </span>
        </div>

        {(() => {
          const jobContent: JobVacancyContent | undefined =
            language === 'en'
              ? selectedOpportunity.jobEn || selectedOpportunity.job
              : selectedOpportunity.job || selectedOpportunity.jobEn;
          const sections: { key: keyof JobVacancyContent; label: string }[] = [
            { key: 'about', label: t('opportunities.jobSections.about') },
            { key: 'responsibilities', label: t('opportunities.jobSections.responsibilities') },
            { key: 'requirements', label: t('opportunities.jobSections.requirements') },
            { key: 'offer', label: t('opportunities.jobSections.offer') },
            { key: 'conditions', label: t('opportunities.jobSections.conditions') },
            { key: 'howToApply', label: t('opportunities.jobSections.howToApply') },
          ];
          const hasStructured =
            isJob(selectedOpportunity) &&
            sections.some((s) => (jobContent?.[s.key] || '').trim());

          if (hasStructured && jobContent) {
            return (
              <div className="space-y-7 mb-8 text-gray-600 dark:text-gray-300">
                {sections.map((s) => {
                  const raw = (jobContent[s.key] || '').trim();
                  if (!raw) return null;
                  const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
                  const asList = lines.length > 1 || lines.some((l) => /^[•\-\u2013*]/.test(l));
                  return (
                    <section key={s.key}>
                      <h4 className="text-lg font-bold text-kmmr-blue dark:text-white mb-2">
                        {s.label}
                      </h4>
                      {asList ? (
                        <ul className="space-y-2 list-none pl-0">
                          {lines.map((line, i) => (
                            <li key={i} className="flex gap-2 leading-relaxed">
                              <span className="text-kmmr-pink font-bold shrink-0">•</span>
                              <span>{line.replace(/^[•\-\u2013*]\s*/, '')}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="whitespace-pre-wrap leading-relaxed text-base md:text-lg">
                          {raw}
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
            );
          }

          return (
            <div className="prose dark:prose-invert text-gray-600 dark:text-gray-300 mb-8 w-full max-w-none">
              <p className="whitespace-pre-wrap leading-relaxed text-base md:text-lg">
                {selectedOpportunity.description}
              </p>
            </div>
          );
        })()}

        {selectedOpportunity.hasRegistration === false ? (
          <div className="w-full bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 font-bold py-4 rounded-full text-center">
            {t('opportunities.registrationClosed')}
          </div>
        ) : (
          <button
            type="button"
            onClick={() =>
              handleApply(
                selectedOpportunity,
                onlyModal || location.state?.backgroundLocation ? 'detail_modal' : 'detail'
              )
            }
            className="w-full bg-kmmr-pink hover:bg-pink-600 text-white text-lg font-bold py-4 rounded-full shadow-lg shadow-pink-200 dark:shadow-none transition-all flex items-center justify-center gap-2"
          >
            {t('opportunities.apply')}
            <ArrowRight size={20} />
          </button>
        )}
      </div>
    </div>
  ) : null;

  const applyModal = (
    <ApplicationModal
      isOpen={!!applyOpp}
      onClose={handleCloseApply}
      opportunity={applyOpp}
    />
  );

  // Overlay from another page (e.g. home)
  if (onlyModal) {
    // Job → опис, потім форма. Інше → одразу форма.
    if (selectedOpportunity && isJob(selectedOpportunity)) {
      return (
        <>
          <Modal isOpen onClose={handleCloseDetail} size="4xl">
            {detailBody}
          </Modal>
          {applyModal}
        </>
      );
    }
    return (
      <ApplicationModal
        isOpen={!!applyOpp}
        onClose={handleCloseApply}
        opportunity={applyOpp}
      />
    );
  }

  // Full-page vacancy view — тільки для типу «Робота»
  if (id && (loading || isJob(selectedOpportunity))) {
    return (
      <div className="py-10 md:py-16 bg-white dark:bg-gray-950 transition-colors duration-300 min-h-[60vh]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={handleCloseDetail}
            className="inline-flex items-center gap-2 text-sm font-bold text-kmmr-blue dark:text-blue-400 mb-6 hover:text-kmmr-pink transition-colors"
          >
            <ArrowLeft size={18} />
            {t('opportunities.backToList')}
          </button>

          {loading ? (
            <CardSkeleton aspect="aspect-[2/1]" />
          ) : selectedOpportunity ? (
            <div className="border border-gray-100 dark:border-gray-700 rounded-2xl overflow-hidden bg-gray-50 dark:bg-gray-800 shadow-sm">
              {detailBody}
            </div>
          ) : (
            <EmptyState
              title={t('opportunities.notFoundTitle')}
              description={t('opportunities.notFoundDesc')}
            />
          )}
        </div>
        {applyModal}
      </div>
    );
  }

  return (
    <div className="py-16 bg-white dark:bg-gray-950 transition-colors duration-300">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row justify-between items-end mb-12 gap-4">
          <div>
            <span className="text-kmmr-pink font-bold uppercase tracking-widest text-sm mb-2 block">
              {t('opportunities.tag')}
            </span>
            <h2 className="text-4xl font-black text-kmmr-blue dark:text-white">
              {t('opportunities.title')}
            </h2>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <CardSkeleton key={i} aspect="aspect-[4/3]" />
            ))}
          </div>
        ) : opportunities.length === 0 ? (
          <EmptyState
            title={t('opportunities.emptyTitle')}
            description={t('opportunities.emptyDesc')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {opportunities.map((opp) => (
              <div
                key={opp.id}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardActivate(opp);
                  }
                }}
                onClick={() => handleCardActivate(opp)}
                className="border border-gray-100 dark:border-gray-700 rounded-2xl p-6 hover:border-kmmr-pink/30 hover:shadow-lg transition-all duration-300 group bg-gray-50 dark:bg-gray-800 hover:bg-white dark:hover:bg-gray-700 animate-fade-in-up flex flex-col cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kmmr-pink"
              >
                <div className="flex justify-between items-start mb-4">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                      opp.type === 'Volunteering'
                        ? 'bg-kmmr-green/10 text-kmmr-green'
                        : opp.type === 'Education'
                          ? 'bg-kmmr-blue/10 text-kmmr-blue dark:text-blue-400 dark:bg-blue-400/10'
                          : opp.type === 'Job'
                            ? 'bg-kmmr-pink/10 text-kmmr-pink'
                            : 'bg-kmmr-pink/10 text-kmmr-pink'
                    }`}
                  >
                    {getTypeLabel(opp.type)}
                  </span>
                  <div
                    className={`flex items-center gap-1 text-xs font-semibold ${
                      !opp.deadline ? 'text-green-600' : 'text-gray-400 dark:text-gray-500'
                    }`}
                  >
                    <Clock size={12} />
                    <span>
                      {opp.deadline
                        ? formatDisplayDate(opp.deadline, language)
                        : t('opportunities.ongoing')}
                    </span>
                  </div>
                </div>

                <h3 className="text-xl font-bold text-kmmr-blue dark:text-white mb-3 group-hover:text-kmmr-pink transition-colors">
                  {opp.title}
                </h3>
                <p className="text-gray-600 dark:text-gray-400 text-sm mb-6 line-clamp-3 flex-grow">
                  {opp.description}
                </p>

                <span className="text-sm font-bold text-kmmr-blue dark:text-blue-400 border-b-2 border-transparent group-hover:border-kmmr-pink transition-all self-start">
                  {isJob(opp) ? t('opportunities.viewDetails') : t('opportunities.apply')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Форма для не-вакансій з URL /opportunities/:id */}
      {applyModal}
    </div>
  );
};
